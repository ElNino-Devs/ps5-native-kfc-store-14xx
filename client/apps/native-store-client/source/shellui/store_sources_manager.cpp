// SPDX-License-Identifier: GPL-3.0-or-later
#include "store_sources_manager.hpp"
#include "store_public_origin.hpp"

#include <cJSON.hpp>

#include <arpa/inet.h>
#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fcntl.h>
#include <mutex>
#include <netinet/in.h>
#include <poll.h>
#include <pthread.h>
#include <string>
#include <string_view>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <unistd.h>
#include <vector>

namespace homebrew_tab {
namespace {

constexpr const char *kSourcesDir = "/user/data/kfcstore";
constexpr const char *kSourcesFile = "/user/data/kfcstore/sources.json";
constexpr const char *kSourcesTemp = "/user/data/kfcstore/sources.json.tmp";
constexpr const char *kRuntimeDir = "/user/data/KfcStoreRuntime";
constexpr std::size_t kMaxSources = 32;
constexpr std::size_t kMaxRequestBytes = 8192;

const char kSourcesUiHtml[] =
#include "store_sources_ui.inc"
;

struct SavedSource {
  std::string id;
  std::string name;
  std::string url;
};

struct ManagerState {
  std::mutex mutex;
  std::vector<SavedSource> sources;
  std::string active_url;
  std::string running_url;
  std::string pending_initial_url;
  std::string pending_switch_url;
  bool hook_armed = false;
  bool catalog_ready = false;
  bool switching = false;
  bool started = false;
  unsigned next_id = 1;
  StoreSourcesCallbacks callbacks{};
};

ManagerState g_mgr;

void notify_user(const char *msg) {
  StoreSourcesCallbacks cb{};
  {
    std::lock_guard<std::mutex> lock(g_mgr.mutex);
    cb = g_mgr.callbacks;
  }
  if (cb.notify && msg) cb.notify(msg);
}

std::string sanitize_name(std::string_view raw, std::string_view fallback_url) {
  while (!raw.empty() && (raw.front() == ' ' || raw.front() == '\t' ||
                          raw.front() == '\r' || raw.front() == '\n'))
    raw.remove_prefix(1);
  while (!raw.empty() && (raw.back() == ' ' || raw.back() == '\t' ||
                          raw.back() == '\r' || raw.back() == '\n'))
    raw.remove_suffix(1);
  std::string out;
  out.reserve(64);
  for (unsigned char ch : raw) {
    if (out.size() >= 64) break;
    if (ch >= 0x20u && ch <= 0x7eu) out.push_back(static_cast<char>(ch));
  }
  if (!out.empty()) return out;
  if (fallback_url.starts_with("http://")) fallback_url.remove_prefix(7);
  else if (fallback_url.starts_with("https://")) fallback_url.remove_prefix(8);
  return std::string(fallback_url.substr(0, 48));
}

bool write_all_fd(int fd, const char *data, std::size_t len) {
  while (len > 0) {
    const ssize_t n = write(fd, data, len);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return false;
    data += n;
    len -= static_cast<std::size_t>(n);
  }
  return true;
}

bool send_all_sock(int fd, std::string_view data) {
  std::size_t sent = 0;
  while (sent < data.size()) {
    const ssize_t n = send(fd, data.data() + sent, data.size() - sent, 0);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return false;
    sent += static_cast<std::size_t>(n);
  }
  return true;
}

void load_sources_locked() {
  g_mgr.sources.clear();
  const int fd = open(kSourcesFile, O_RDONLY | O_NOFOLLOW);
  if (fd >= 0) {
    struct stat st{};
    if (fstat(fd, &st) == 0 && S_ISREG(st.st_mode) && st.st_size > 0 &&
        st.st_size <= 65536) {
      std::string raw(static_cast<std::size_t>(st.st_size), '\0');
      std::size_t got = 0;
      while (got < raw.size()) {
        const ssize_t n = read(fd, raw.data() + got, raw.size() - got);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) break;
        got += static_cast<std::size_t>(n);
      }
      if (got == raw.size()) {
        cJSON *root = cJSON_Parse(raw.c_str());
        if (root) {
          cJSON *arr = cJSON_GetObjectItemCaseSensitive(root, "sources");
          if (cJSON_IsArray(arr)) {
            const int count = cJSON_GetArraySize(arr);
            for (int i = 0; i < count && g_mgr.sources.size() < kMaxSources;
                 ++i) {
              cJSON *item = cJSON_GetArrayItem(arr, i);
              if (!cJSON_IsObject(item)) continue;
              cJSON *jid = cJSON_GetObjectItemCaseSensitive(item, "id");
              cJSON *jname = cJSON_GetObjectItemCaseSensitive(item, "name");
              cJSON *jurl = cJSON_GetObjectItemCaseSensitive(item, "url");
              if (!cJSON_IsString(jurl) || !jurl->valuestring) continue;
              const std::string norm =
                  normalize_user_store_origin_input(jurl->valuestring);
              if (norm.empty()) continue;
              std::string id = (cJSON_IsString(jid) && jid->valuestring &&
                                jid->valuestring[0])
                  ? std::string(jid->valuestring)
                  : ("src-" + std::to_string(g_mgr.next_id++));
              std::string name = sanitize_name(
                  (cJSON_IsString(jname) && jname->valuestring)
                      ? jname->valuestring
                      : "",
                  norm);
              g_mgr.sources.push_back({std::move(id), std::move(name), norm});
              ++g_mgr.next_id;
            }
          }
          cJSON_Delete(root);
        }
      }
    }
    (void)close(fd);
  }

  // Ensure the active origin from server-origin.txt is represented.
  const std::string disk_origin = read_public_store_origin();
  if (!disk_origin.empty()) {
    g_mgr.active_url = disk_origin;
    bool found = false;
    for (const auto &s : g_mgr.sources) {
      if (s.url == disk_origin) {
        found = true;
        break;
      }
    }
    if (!found && g_mgr.sources.size() < kMaxSources) {
      g_mgr.sources.push_back(
          {"src-" + std::to_string(g_mgr.next_id++),
           sanitize_name("Default Store", disk_origin), disk_origin});
    }
  }
}

bool save_sources_locked() {
  (void)mkdir(kSourcesDir, 0700);
  (void)chmod(kSourcesDir, 0700);

  cJSON *root = cJSON_CreateObject();
  if (!root) return false;
  cJSON *arr = cJSON_AddArrayToObject(root, "sources");
  if (!arr) {
    cJSON_Delete(root);
    return false;
  }
  for (const auto &s : g_mgr.sources) {
    cJSON *item = cJSON_CreateObject();
    if (!item) continue;
    cJSON_AddStringToObject(item, "id", s.id.c_str());
    cJSON_AddStringToObject(item, "name", s.name.c_str());
    cJSON_AddStringToObject(item, "url", s.url.c_str());
    cJSON_AddItemToArray(arr, item);
  }
  char *printed = cJSON_PrintUnformatted(root);
  cJSON_Delete(root);
  if (!printed) return false;

  (void)unlink(kSourcesTemp);
  const int fd = open(kSourcesTemp, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW,
                      0600);
  bool ok = false;
  if (fd >= 0) {
    (void)fchmod(fd, 0600);
    const std::size_t len = std::strlen(printed);
    ok = write_all_fd(fd, printed, len) && write_all_fd(fd, "\n", 1) &&
         fsync(fd) == 0;
    ok = (close(fd) == 0) && ok;
    if (ok) ok = (rename(kSourcesTemp, kSourcesFile) == 0);
    if (!ok) (void)unlink(kSourcesTemp);
  }
  cJSON_free(printed);
  return ok;
}

void prepare_runtime_for_origin(const std::string &url) {
  // Replace the helper's runtime origin and clear stale pairing/console files
  // so the reloaded helper enrolls cleanly against the new server with no reboot.
  (void)mkdir(kRuntimeDir, 0700);
  (void)chmod(kRuntimeDir, 0700);
  (void)unlink((std::string(kRuntimeDir) + "/pairing.json").c_str());
  (void)unlink((std::string(kRuntimeDir) + "/console-identity.json").c_str());
  (void)unlink((std::string(kRuntimeDir) + "/server-origin.txt").c_str());
  (void)save_public_store_origin(url, kRuntimeDir);
}

bool activate_url_locked(const std::string &url, bool &live_switch) {
  live_switch = false;
  if (!save_public_store_origin(url)) return false;
  g_mgr.active_url = url;
  if (g_mgr.running_url.empty()) {
    // First-run activation: wake HomebrewTabShell to arm Store immediately.
    g_mgr.pending_initial_url = url;
    g_mgr.switching = false;
  } else if (g_mgr.running_url != url) {
    // Live hot-switch without PS5 reboot!
    prepare_runtime_for_origin(url);
    g_mgr.pending_switch_url = url;
    g_mgr.switching = true;
    g_mgr.catalog_ready = false;
    live_switch = true;
  } else {
    g_mgr.switching = false;
  }
  return true;
}

std::string build_state_json_locked() {
  cJSON *root = cJSON_CreateObject();
  if (!root) return "{}";
  cJSON_AddStringToObject(root, "activeUrl", g_mgr.active_url.c_str());
  cJSON_AddStringToObject(root, "runningUrl", g_mgr.running_url.c_str());
  cJSON_AddBoolToObject(root, "switching", g_mgr.switching);
  cJSON_AddBoolToObject(root, "hookArmed", g_mgr.hook_armed);
  cJSON_AddBoolToObject(root, "catalogReady", g_mgr.catalog_ready);
  cJSON *arr = cJSON_AddArrayToObject(root, "sources");
  if (arr) {
    for (const auto &s : g_mgr.sources) {
      cJSON *item = cJSON_CreateObject();
      if (!item) continue;
      cJSON_AddStringToObject(item, "id", s.id.c_str());
      cJSON_AddStringToObject(item, "name", s.name.c_str());
      cJSON_AddStringToObject(item, "url", s.url.c_str());
      cJSON_AddItemToArray(arr, item);
    }
  }
  char *printed = cJSON_PrintUnformatted(root);
  cJSON_Delete(root);
  if (!printed) return "{}";
  std::string out(printed);
  cJSON_free(printed);
  return out;
}

struct HealthProbeResult {
  bool ok = false;
  int games = -1;
  int packages = -1;
  std::string error;
};

HealthProbeResult probe_health_detailed(std::string_view origin) {
  HealthProbeResult res{};
  if (!valid_public_store_origin(origin)) {
    res.error = "Invalid server address";
    return res;
  }
  if (origin.starts_with("https://")) {
    res.ok = true;
    return res;
  }
  const std::string_view authority = origin.substr(7);
  const std::size_t colon = authority.find(':');
  const std::string host(authority.substr(0, colon));
  unsigned port = 4178;
  if (colon != std::string_view::npos) {
    port = 0;
    for (unsigned char ch : authority.substr(colon + 1)) {
      if (ch < '0' || ch > '9') {
        res.error = "Invalid port";
        return res;
      }
      port = port * 10u + static_cast<unsigned>(ch - '0');
    }
  }
  struct sockaddr_in addr{};
  addr.sin_family = AF_INET;
  addr.sin_port = htons(static_cast<std::uint16_t>(port));
  if (inet_pton(AF_INET, host.c_str(), &addr.sin_addr) != 1) {
    res.error = "Invalid IPv4 address";
    return res;
  }
  const int fd = socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) {
    res.error = "Socket unavailable";
    return res;
  }
  const int flags = fcntl(fd, F_GETFL, 0);
  if (flags >= 0) (void)fcntl(fd, F_SETFL, flags | O_NONBLOCK);
  int rc = connect(fd, reinterpret_cast<const struct sockaddr *>(&addr),
                   sizeof(addr));
  if (rc < 0 && errno != EINPROGRESS) {
    (void)close(fd);
    res.error = "Connection refused";
    return res;
  }
  if (rc < 0) {
    struct pollfd pfd{};
    pfd.fd = fd;
    pfd.events = POLLOUT;
    if (poll(&pfd, 1, 3000) != 1) {
      (void)close(fd);
      res.error = "Connection timed out";
      return res;
    }
    int so_error = 0;
    socklen_t len = sizeof(so_error);
    if (getsockopt(fd, SOL_SOCKET, SO_ERROR, &so_error, &len) != 0 ||
        so_error != 0) {
      (void)close(fd);
      res.error = "Server unreachable";
      return res;
    }
  }
  if (flags >= 0) (void)fcntl(fd, F_SETFL, flags);
  struct timeval tv{};
  tv.tv_sec = 3;
  tv.tv_usec = 0;
  (void)setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
  (void)setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));

  char request[256]{};
  const int req_len = std::snprintf(
      request, sizeof(request),
      "GET /api/health HTTP/1.1\r\nHost: %s:%u\r\nConnection: close\r\n\r\n",
      host.c_str(), port);
  if (req_len <= 0 || req_len >= static_cast<int>(sizeof(request)) ||
      !send_all_sock(fd, std::string_view(request,
                                          static_cast<std::size_t>(req_len)))) {
    (void)close(fd);
    res.error = "Send failed";
    return res;
  }
  std::string reply;
  char chunk[512]{};
  while (reply.size() < 4096) {
    const ssize_t got = recv(fd, chunk, sizeof(chunk), 0);
    if (got < 0 && errno == EINTR) continue;
    if (got <= 0) break;
    reply.append(chunk, static_cast<std::size_t>(got));
  }
  (void)close(fd);
  if (reply.size() < 12 || reply.compare(0, 7, "HTTP/1.") != 0 ||
      reply.find(" 200") == std::string::npos) {
    res.error = "Server did not return HTTP 200";
    return res;
  }
  res.ok = true;
  const std::size_t body_pos = reply.find("\r\n\r\n");
  if (body_pos != std::string::npos) {
    cJSON *json = cJSON_Parse(reply.c_str() + body_pos + 4);
    if (json) {
      cJSON *jg = cJSON_GetObjectItemCaseSensitive(json, "games");
      cJSON *jp = cJSON_GetObjectItemCaseSensitive(json, "packages");
      if (cJSON_IsNumber(jg)) res.games = jg->valueint;
      if (cJSON_IsNumber(jp)) res.packages = jp->valueint;
      cJSON_Delete(json);
    }
  }
  return res;
}

void send_http(int fd, int status, const char *reason, const char *content_type,
               std::string_view body) {
  char header[512]{};
  const int n = std::snprintf(
      header, sizeof(header),
      "HTTP/1.1 %d %s\r\n"
      "Content-Type: %s\r\n"
      "Content-Length: %zu\r\n"
      "Cache-Control: no-store\r\n"
      "Access-Control-Allow-Origin: *\r\n"
      "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
      "Access-Control-Allow-Headers: Content-Type\r\n"
      "Connection: close\r\n\r\n",
      status, reason, content_type, body.size());
  if (n > 0 && n < static_cast<int>(sizeof(header))) {
    (void)send_all_sock(fd, std::string_view(header, static_cast<std::size_t>(n)));
    if (!body.empty()) (void)send_all_sock(fd, body);
  }
}

void send_json_error(int fd, int status, const char *reason,
                     const char *message) {
  cJSON *obj = cJSON_CreateObject();
  if (!obj) {
    send_http(fd, status, reason, "application/json; charset=utf-8",
              "{\"error\":\"Internal error\"}");
    return;
  }
  cJSON_AddStringToObject(obj, "error", message);
  char *printed = cJSON_PrintUnformatted(obj);
  cJSON_Delete(obj);
  if (printed) {
    send_http(fd, status, reason, "application/json; charset=utf-8", printed);
    cJSON_free(printed);
  }
}

void handle_client(int fd) {
  struct timeval tv{};
  tv.tv_sec = 4;
  tv.tv_usec = 0;
  (void)setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
  (void)setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));

  std::string req;
  req.reserve(1024);
  char buf[1024]{};
  std::size_t header_end = std::string::npos;
  std::size_t content_length = 0;
  while (req.size() < kMaxRequestBytes) {
    const ssize_t n = recv(fd, buf, sizeof(buf), 0);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) break;
    req.append(buf, static_cast<std::size_t>(n));
    if (header_end == std::string::npos) {
      header_end = req.find("\r\n\r\n");
      if (header_end != std::string::npos) {
        const std::string_view hdrs(req.data(), header_end);
        const std::size_t cl = hdrs.find("Content-Length:");
        const std::size_t cl2 = cl == std::string_view::npos
            ? hdrs.find("content-length:") : cl;
        if (cl2 != std::string_view::npos) {
          content_length = static_cast<std::size_t>(
              std::strtoul(req.c_str() + cl2 + 15, nullptr, 10));
          if (content_length > 4096) {
            send_json_error(fd, 413, "Payload Too Large", "Request too large");
            return;
          }
        }
      }
    }
    if (header_end != std::string::npos &&
        req.size() >= header_end + 4 + content_length)
      break;
  }
  if (header_end == std::string::npos) return;

  const std::size_t line_end = req.find("\r\n");
  if (line_end == std::string::npos) return;
  const std::string_view first(req.data(), line_end);
  const std::size_t sp1 = first.find(' ');
  const std::size_t sp2 = sp1 == std::string_view::npos
      ? std::string_view::npos : first.find(' ', sp1 + 1);
  if (sp1 == std::string_view::npos || sp2 == std::string_view::npos) return;
  const std::string_view method = first.substr(0, sp1);
  std::string_view target = first.substr(sp1 + 1, sp2 - sp1 - 1);
  const std::size_t qpos = target.find('?');
  if (qpos != std::string_view::npos) target = target.substr(0, qpos);

  if (method == "OPTIONS") {
    send_http(fd, 204, "No Content", "text/plain", {});
    return;
  }
  if (method == "GET" && (target == "/" || target == "/index.html")) {
    send_http(fd, 200, "OK", "text/html; charset=utf-8",
              std::string_view(kSourcesUiHtml, sizeof(kSourcesUiHtml) - 1));
    return;
  }
  if (method == "GET" && target == "/api/sources") {
    std::string body;
    {
      std::lock_guard<std::mutex> lock(g_mgr.mutex);
      body = build_state_json_locked();
    }
    send_http(fd, 200, "OK", "application/json; charset=utf-8", body);
    return;
  }
  if (method != "POST") {
    send_json_error(fd, 404, "Not Found", "Not found");
    return;
  }

  const std::string body_str =
      req.substr(header_end + 4, content_length);
  cJSON *json = cJSON_Parse(body_str.c_str());
  if (!json || !cJSON_IsObject(json)) {
    if (json) cJSON_Delete(json);
    send_json_error(fd, 400, "Bad Request", "Invalid JSON body");
    return;
  }

  if (target == "/api/sources/test") {
    cJSON *jurl = cJSON_GetObjectItemCaseSensitive(json, "url");
    const std::string raw = (cJSON_IsString(jurl) && jurl->valuestring)
        ? std::string(jurl->valuestring) : std::string();
    cJSON_Delete(json);
    const std::string norm = normalize_user_store_origin_input(raw);
    if (norm.empty()) {
      send_json_error(fd, 400, "Bad Request",
                      "Invalid server address (use LAN IP:port or https://...)");
      return;
    }
    const auto probe = probe_health_detailed(norm);
    cJSON *reply = cJSON_CreateObject();
    cJSON_AddBoolToObject(reply, "ok", probe.ok);
    cJSON_AddStringToObject(reply, "url", norm.c_str());
    cJSON_AddNumberToObject(reply, "games", probe.games);
    cJSON_AddNumberToObject(reply, "packages", probe.packages);
    if (!probe.error.empty())
      cJSON_AddStringToObject(reply, "error", probe.error.c_str());
    char *printed = cJSON_PrintUnformatted(reply);
    cJSON_Delete(reply);
    if (printed) {
      send_http(fd, 200, "OK", "application/json; charset=utf-8", printed);
      cJSON_free(printed);
    }
    return;
  }

  if (target == "/api/sources/add") {
    cJSON *jname = cJSON_GetObjectItemCaseSensitive(json, "name");
    cJSON *jurl = cJSON_GetObjectItemCaseSensitive(json, "url");
    cJSON *jact = cJSON_GetObjectItemCaseSensitive(json, "activate");
    const std::string raw_name = (cJSON_IsString(jname) && jname->valuestring)
        ? std::string(jname->valuestring) : std::string();
    const std::string raw_url = (cJSON_IsString(jurl) && jurl->valuestring)
        ? std::string(jurl->valuestring) : std::string();
    const bool want_activate = cJSON_IsTrue(jact);
    cJSON_Delete(json);

    const std::string norm = normalize_user_store_origin_input(raw_url);
    if (norm.empty()) {
      send_json_error(fd, 400, "Bad Request",
                      "Invalid server address (use LAN IP:port or https://...)");
      return;
    }
    std::string reply;
    bool notify_switch = false;
    {
      std::lock_guard<std::mutex> lock(g_mgr.mutex);
      if (g_mgr.sources.size() >= kMaxSources) {
        send_json_error(fd, 400, "Bad Request", "Maximum saved sources reached");
        return;
      }
      const std::string clean_name = sanitize_name(raw_name, norm);
      bool updated_existing = false;
      for (auto &s : g_mgr.sources) {
        if (s.url == norm) {
          s.name = clean_name;
          updated_existing = true;
          break;
        }
      }
      if (!updated_existing) {
        g_mgr.sources.push_back(
            {"src-" + std::to_string(g_mgr.next_id++), clean_name, norm});
      }
      (void)save_sources_locked();
      if (want_activate || g_mgr.active_url.empty()) {
        if (!activate_url_locked(norm, notify_switch)) {
          send_json_error(fd, 500, "Internal Server Error",
                          "Could not save active server origin");
          return;
        }
      }
      reply = build_state_json_locked();
    }
    if (notify_switch)
      notify_user("KFC Store: Switching source... Please wait.");
    send_http(fd, 200, "OK", "application/json; charset=utf-8", reply);
    return;
  }

  if (target == "/api/sources/update") {
    cJSON *jid = cJSON_GetObjectItemCaseSensitive(json, "id");
    cJSON *jname = cJSON_GetObjectItemCaseSensitive(json, "name");
    cJSON *jurl = cJSON_GetObjectItemCaseSensitive(json, "url");
    const std::string id = (cJSON_IsString(jid) && jid->valuestring)
        ? std::string(jid->valuestring) : std::string();
    const std::string raw_name = (cJSON_IsString(jname) && jname->valuestring)
        ? std::string(jname->valuestring) : std::string();
    const std::string raw_url = (cJSON_IsString(jurl) && jurl->valuestring)
        ? std::string(jurl->valuestring) : std::string();
    cJSON_Delete(json);

    const std::string norm = normalize_user_store_origin_input(raw_url);
    if (id.empty() || norm.empty()) {
      send_json_error(fd, 400, "Bad Request",
                      "Invalid source ID or server address");
      return;
    }
    std::string reply;
    bool notify_switch = false;
    {
      std::lock_guard<std::mutex> lock(g_mgr.mutex);
      bool found = false;
      for (auto &s : g_mgr.sources) {
        if (s.id == id) {
          const bool was_active = (s.url == g_mgr.active_url);
          s.name = sanitize_name(raw_name, norm);
          s.url = norm;
          found = true;
          (void)save_sources_locked();
          if (was_active) (void)activate_url_locked(norm, notify_switch);
          break;
        }
      }
      if (!found) {
        send_json_error(fd, 404, "Not Found", "Source not found");
        return;
      }
      reply = build_state_json_locked();
    }
    if (notify_switch)
      notify_user("KFC Store: Updating source... Please wait.");
    send_http(fd, 200, "OK", "application/json; charset=utf-8", reply);
    return;
  }

  if (target == "/api/sources/delete") {
    cJSON *jid = cJSON_GetObjectItemCaseSensitive(json, "id");
    const std::string id = (cJSON_IsString(jid) && jid->valuestring)
        ? std::string(jid->valuestring) : std::string();
    cJSON_Delete(json);

    std::string reply;
    {
      std::lock_guard<std::mutex> lock(g_mgr.mutex);
      for (auto it = g_mgr.sources.begin(); it != g_mgr.sources.end(); ++it) {
        if (it->id == id) {
          g_mgr.sources.erase(it);
          (void)save_sources_locked();
          break;
        }
      }
      reply = build_state_json_locked();
    }
    send_http(fd, 200, "OK", "application/json; charset=utf-8", reply);
    return;
  }

  if (target == "/api/sources/activate") {
    cJSON *jid = cJSON_GetObjectItemCaseSensitive(json, "id");
    const std::string id = (cJSON_IsString(jid) && jid->valuestring)
        ? std::string(jid->valuestring) : std::string();
    cJSON_Delete(json);

    std::string reply;
    bool notify_switch = false;
    {
      std::lock_guard<std::mutex> lock(g_mgr.mutex);
      std::string chosen_url;
      for (const auto &s : g_mgr.sources) {
        if (s.id == id) {
          chosen_url = s.url;
          break;
        }
      }
      if (chosen_url.empty()) {
        send_json_error(fd, 404, "Not Found", "Source not found");
        return;
      }
      if (!activate_url_locked(chosen_url, notify_switch)) {
        send_json_error(fd, 500, "Internal Server Error",
                        "Could not save active server origin");
        return;
      }
      reply = build_state_json_locked();
    }
    if (notify_switch)
      notify_user("KFC Store: Switching source... Please wait.");
    send_http(fd, 200, "OK", "application/json; charset=utf-8", reply);
    return;
  }

  cJSON_Delete(json);
  send_json_error(fd, 404, "Not Found", "Unknown endpoint");
}

void *server_thread(void *arg) {
  const int listen_fd = static_cast<int>(reinterpret_cast<std::intptr_t>(arg));
  for (;;) {
    int client_fd = accept(listen_fd, nullptr, nullptr);
    if (client_fd < 0) {
      if (errno == EINTR) continue;
      usleep(100000);
      continue;
    }
    handle_client(client_fd);
    (void)close(client_fd);
  }
  return nullptr;
}

} // namespace

bool start_store_sources_manager(const std::string &running_origin,
                                 StoreSourcesCallbacks callbacks) {
  std::lock_guard<std::mutex> lock(g_mgr.mutex);
  if (g_mgr.started) return true;
  g_mgr.callbacks = callbacks;
  g_mgr.running_url = running_origin;
  load_sources_locked();

  const int fd = socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) return false;
  int reuse = 1;
  (void)setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &reuse, sizeof(reuse));
  struct sockaddr_in addr{};
  addr.sin_family = AF_INET;
  addr.sin_port = htons(kKfcSourcesManagerPort);
  addr.sin_addr.s_addr = htonl(INADDR_ANY);
  if (bind(fd, reinterpret_cast<const struct sockaddr *>(&addr),
           sizeof(addr)) != 0 ||
      listen(fd, 8) != 0) {
    (void)close(fd);
    return false;
  }

  pthread_t thr{};
  pthread_attr_t attr{};
  pthread_attr_init(&attr);
  pthread_attr_setdetachstate(&attr, PTHREAD_CREATE_DETACHED);
  const bool ok =
      pthread_create(&thr, &attr, server_thread,
                     reinterpret_cast<void *>(static_cast<std::intptr_t>(fd))) == 0;
  pthread_attr_destroy(&attr);
  if (!ok) {
    (void)close(fd);
    return false;
  }
  g_mgr.started = true;
  return true;
}

void store_sources_set_runtime_state(const std::string &running_origin,
                                     bool hook_armed, bool catalog_ready) {
  std::lock_guard<std::mutex> lock(g_mgr.mutex);
  if (!running_origin.empty()) g_mgr.running_url = running_origin;
  g_mgr.hook_armed = hook_armed;
  g_mgr.catalog_ready = catalog_ready;
  if (catalog_ready && g_mgr.running_url == g_mgr.active_url)
    g_mgr.switching = false;
}

std::string store_sources_take_initial_origin() {
  std::lock_guard<std::mutex> lock(g_mgr.mutex);
  if (g_mgr.pending_initial_url.empty()) return {};
  std::string out = std::move(g_mgr.pending_initial_url);
  g_mgr.pending_initial_url.clear();
  return out;
}

std::string store_sources_take_switch_origin() {
  std::lock_guard<std::mutex> lock(g_mgr.mutex);
  if (g_mgr.pending_switch_url.empty()) return {};
  std::string out = std::move(g_mgr.pending_switch_url);
  g_mgr.pending_switch_url.clear();
  return out;
}

} // namespace homebrew_tab
