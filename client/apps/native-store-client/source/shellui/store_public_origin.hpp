#pragma once

#include "../../../kfc-shop/native/src/server_origin.hpp"

#include <arpa/inet.h>
#include <cerrno>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <fcntl.h>
#include <netinet/in.h>
#include <poll.h>
#include <string>
#include <string_view>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <unistd.h>

namespace homebrew_tab {
namespace public_origin_detail {

inline bool trusted_owner(const struct stat &info) {
  return info.st_uid == 0 || info.st_uid == geteuid();
}

inline bool private_ipv4(std::string_view host) {
  unsigned octets[4]{};
  for (unsigned part = 0; part < 4; ++part) {
    const std::size_t end = host.find('.');
    const std::string_view value = host.substr(0, end);
    if (value.empty() || value.size() > 3 ||
        (value.size() > 1 && value.front() == '0')) return false;
    unsigned number = 0;
    for (unsigned char ch : value) {
      if (ch < '0' || ch > '9') return false;
      number = number * 10 + (ch - '0');
    }
    if (number > 255) return false;
    octets[part] = number;
    if (part < 3) {
      if (end == std::string_view::npos) return false;
      host.remove_prefix(end + 1);
    } else if (end != std::string_view::npos) return false;
  }
  return octets[0] == 10 ||
      (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] == 192 && octets[1] == 168) ||
      (octets[0] == 127);
}

inline bool write_all_fd(int fd, const char *data, std::size_t length) {
  while (length > 0) {
    const ssize_t written = write(fd, data, length);
    if (written < 0 && errno == EINTR) continue;
    if (written <= 0) return false;
    data += written;
    length -= static_cast<std::size_t>(written);
  }
  return true;
}

} // namespace public_origin_detail

// A public binary has no built-in server address. Cleartext is limited to an
// explicitly configured private IPv4 host; a remote server must use HTTPS.
inline bool valid_public_store_origin(std::string_view value) {
  if (value.empty() || kfc::normalize_store_origin(value) != value)
    return false;
  if (value.starts_with("https://")) return true;
  if (!value.starts_with("http://")) return false;
  const std::string_view authority = value.substr(7);
  const std::size_t colon = authority.find(':');
  return public_origin_detail::private_ipv4(authority.substr(0, colon));
}

// Normalize user keyboard input into a valid origin.
// Bare LAN IPv4 addresses automatically get http:// and default port :4178.
inline std::string normalize_user_store_origin_input(std::string_view raw) {
  while (!raw.empty() && (raw.front() == ' ' || raw.front() == '\t' ||
                          raw.front() == '\r' || raw.front() == '\n'))
    raw.remove_prefix(1);
  while (!raw.empty() && (raw.back() == ' ' || raw.back() == '\t' ||
                          raw.back() == '\r' || raw.back() == '\n' ||
                          raw.back() == '/'))
    raw.remove_suffix(1);
  if (raw.empty() || raw.size() > 240) return {};

  std::string candidate;
  if (raw.starts_with("http://") || raw.starts_with("https://")) {
    candidate.assign(raw);
    if (raw.starts_with("http://")) {
      const std::string_view authority = raw.substr(7);
      if (authority.find(':') == std::string_view::npos &&
          public_origin_detail::private_ipv4(authority))
        candidate += ":4178";
    }
  } else {
    const std::size_t colon = raw.find(':');
    const std::string_view host = raw.substr(0, colon);
    if (public_origin_detail::private_ipv4(host)) {
      candidate = "http://";
      candidate.append(raw);
      if (colon == std::string_view::npos) candidate += ":4178";
    } else {
      candidate = "https://";
      candidate.append(raw);
    }
  }
  const std::string normalized = kfc::normalize_store_origin(candidate);
  return valid_public_store_origin(normalized) ? normalized : std::string{};
}

// Quick 3-second TCP /api/health probe for LAN http:// origins.
// Valid https:// origins are accepted without a plain-socket TLS probe.
inline bool probe_store_origin_health(std::string_view origin) {
  if (!valid_public_store_origin(origin)) return false;
  if (origin.starts_with("https://")) return true;
  if (!origin.starts_with("http://")) return false;
  const std::string_view authority = origin.substr(7);
  const std::size_t colon = authority.find(':');
  const std::string host(authority.substr(0, colon));
  unsigned port = 4178;
  if (colon != std::string_view::npos) {
    port = 0;
    const std::string_view port_str = authority.substr(colon + 1);
    if (port_str.empty() || port_str.size() > 5) return false;
    for (unsigned char ch : port_str) {
      if (ch < '0' || ch > '9') return false;
      port = port * 10u + static_cast<unsigned>(ch - '0');
    }
    if (port == 0 || port > 65535u) return false;
  }
  struct sockaddr_in addr{};
  addr.sin_family = AF_INET;
  addr.sin_port = htons(static_cast<std::uint16_t>(port));
  if (inet_pton(AF_INET, host.c_str(), &addr.sin_addr) != 1) return false;

  const int fd = socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) return false;
  const int flags = fcntl(fd, F_GETFL, 0);
  if (flags >= 0) (void)fcntl(fd, F_SETFL, flags | O_NONBLOCK);

  int rc = connect(fd, reinterpret_cast<const struct sockaddr *>(&addr),
                   sizeof(addr));
  if (rc < 0 && errno != EINPROGRESS) {
    (void)close(fd);
    return false;
  }
  if (rc < 0) {
    struct pollfd pfd{};
    pfd.fd = fd;
    pfd.events = POLLOUT;
    if (poll(&pfd, 1, 3000) != 1) {
      (void)close(fd);
      return false;
    }
    int so_error = 0;
    socklen_t len = sizeof(so_error);
    if (getsockopt(fd, SOL_SOCKET, SO_ERROR, &so_error, &len) != 0 ||
        so_error != 0) {
      (void)close(fd);
      return false;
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
  bool ok = req_len > 0 && req_len < static_cast<int>(sizeof(request)) &&
      send(fd, request, static_cast<std::size_t>(req_len), 0) == req_len;
  char reply[512]{};
  if (ok) {
    const ssize_t got = recv(fd, reply, sizeof(reply) - 1, 0);
    ok = got >= 12 &&
        std::strncmp(reply, "HTTP/1.", 7) == 0 &&
        std::strstr(reply, " 200") != nullptr;
  }
  (void)close(fd);
  return ok;
}

// ShellUI's view of the administrator's /data/kfcstore directory is
// /user/data/kfcstore. The helper continues to use its private
// /user/data/KfcStoreRuntime selection; ShellUI copies the validated origin
// there before installing any hook.
inline std::string read_public_store_origin(
    std::string_view directory = "/user/data/kfcstore") {
  if (directory.empty() || directory.front() != '/' ||
      directory.find('\0') != std::string_view::npos) return {};
  const std::string dir(directory);
  const int dir_fd = open(dir.c_str(), O_RDONLY | O_DIRECTORY | O_NOFOLLOW);
  if (dir_fd < 0) return {};
  struct stat folder{};
  bool okay = fstat(dir_fd, &folder) == 0 && S_ISDIR(folder.st_mode) &&
      public_origin_detail::trusted_owner(folder);
  if (okay && (folder.st_mode & 022) != 0) {
    (void)fchmod(dir_fd, 0700);
    okay = fstat(dir_fd, &folder) == 0 && (folder.st_mode & 022) == 0;
  }
  const int fd = okay ? openat(dir_fd, "server-origin.txt",
      O_RDONLY | O_NOFOLLOW) : -1;
  struct stat file{};
  okay = okay && fd >= 0 && fstat(fd, &file) == 0 &&
      S_ISREG(file.st_mode) && file.st_nlink == 1 &&
      public_origin_detail::trusted_owner(file) &&
      file.st_size > 0 && file.st_size <= 256;
  if (okay && (file.st_mode & 022) != 0) {
    (void)fchmod(fd, 0600);
    okay = fstat(fd, &file) == 0 && (file.st_mode & 022) == 0;
  }
  std::string body;
  if (okay) {
    body.resize(static_cast<std::size_t>(file.st_size));
    std::size_t done = 0;
    while (done < body.size()) {
      const ssize_t count = read(fd, body.data() + done, body.size() - done);
      if (count > 0) done += static_cast<std::size_t>(count);
      else if (count < 0 && errno == EINTR) continue;
      else { okay = false; break; }
    }
    struct stat after{}, named{};
    okay = okay && fstat(fd, &after) == 0 &&
        fstatat(dir_fd, "server-origin.txt", &named,
                AT_SYMLINK_NOFOLLOW) == 0 &&
        after.st_dev == file.st_dev && after.st_ino == file.st_ino &&
        after.st_size == file.st_size &&
        named.st_dev == file.st_dev && named.st_ino == file.st_ino &&
        named.st_size == file.st_size &&
        (named.st_mode & 022) == 0;
  }
  if (fd >= 0) (void)close(fd);
  (void)close(dir_fd);
  if (!okay) return {};
  if (!body.empty() && body.back() == '\n') body.pop_back();
  if (!body.empty() && body.back() == '\r') body.pop_back();
  return valid_public_store_origin(body) ? body : std::string{};
}

inline bool save_public_store_origin(
    std::string_view origin,
    std::string_view directory = "/user/data/kfcstore") {
  if (!valid_public_store_origin(origin) || directory.empty() ||
      directory.front() != '/' ||
      directory.find('\0') != std::string_view::npos) return false;
  const std::string dir(directory);
  if (mkdir(dir.c_str(), 0700) != 0 && errno != EEXIST) return false;
  const int dir_fd = open(dir.c_str(), O_RDONLY | O_DIRECTORY | O_NOFOLLOW);
  if (dir_fd < 0) return false;
  struct stat folder{};
  if (fstat(dir_fd, &folder) != 0 || !S_ISDIR(folder.st_mode) ||
      !public_origin_detail::trusted_owner(folder)) {
    (void)close(dir_fd);
    return false;
  }
  (void)fchmod(dir_fd, 0700);
  (void)unlinkat(dir_fd, "server-origin.tmp", 0);
  const int fd = openat(dir_fd, "server-origin.tmp",
                        O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0600);
  if (fd < 0) {
    (void)close(dir_fd);
    return false;
  }
  (void)fchmod(fd, 0600);
  std::string line(origin);
  line.push_back('\n');
  const bool wrote =
      public_origin_detail::write_all_fd(fd, line.data(), line.size()) &&
      fsync(fd) == 0;
  const bool closed = close(fd) == 0;
  const bool renamed = wrote && closed &&
      renameat(dir_fd, "server-origin.tmp", dir_fd, "server-origin.txt") == 0;
  if (!renamed) (void)unlinkat(dir_fd, "server-origin.tmp", 0);
  (void)close(dir_fd);
  return renamed && read_public_store_origin(directory) == origin;
}

} // namespace homebrew_tab
