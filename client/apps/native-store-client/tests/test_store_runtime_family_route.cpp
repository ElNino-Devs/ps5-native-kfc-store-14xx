#include "../source/shellui/store_runtime_family_route.hpp"

#include <array>
#include <cassert>
#include <cstdint>
#include <string>
#include <vector>

int main() {
  using homebrew_tab::runtime_family_visual_preflight;
  assert(runtime_family_visual_preflight(true, true, true, 4, 36));
  assert(runtime_family_visual_preflight(true, true, true, 256, 36));
  assert(!runtime_family_visual_preflight(false, true, true, 4, 36));
  assert(!runtime_family_visual_preflight(true, false, true, 4, 36));
  assert(!runtime_family_visual_preflight(true, true, false, 4, 36));
  assert(!runtime_family_visual_preflight(true, true, true, 0, 36));
  assert(!runtime_family_visual_preflight(true, true, true, 257, 36));
  assert(!runtime_family_visual_preflight(true, true, true, 4, 35));

  const std::string graph = "|2|3|0|4|1|0|1|5|2|0|6|1|0|7|8|0|2|159|12";
  const std::string status =
      "kfcfam2|3|0|3|605|1764|90|1|3|1|1|1|0|0|6|1|1|0|0|0|0|2|0|75|16|2|3|4|1|1|1|1" + graph;
  std::array<std::uint32_t,
      homebrew_tab::kRuntimeFamilyStatusFields> parsed{};
  const auto parse = [&](const std::string &line) {
    std::vector<std::uint16_t> utf16(line.begin(), line.end());
    return homebrew_tab::parse_runtime_family_status(
        utf16.data(),
        static_cast<int>(utf16.size()), parsed);
  };
  assert(parse(status));
  assert(parsed[2] == 3 && parsed[3] == 605 && parsed[4] == 1764);
  assert(parsed[10] == 1 && parsed[13] == 6 && parsed[22] == 75);
  assert(parsed[23] == 16 && parsed[24] == 2 &&
         parsed[25] == 3 && parsed[26] == 4);
  assert(parsed[27] == 1 && parsed[28] == 1 &&
         parsed[29] == 1 && parsed[30] == 1);
  assert(parsed[31] == 2 && parsed[32] == 3 && parsed[37] == 1);
  assert(parsed[41] == 6 && parsed[44] == 7 && parsed[45] == 8);
  assert(parsed[47] == 2);
  assert(parsed[48] == 159 && parsed[49] == 12);
  const std::string before_entry =
      std::string("kfcfam2|1|0|0|99999|99999|0|0|0|0|0|0|0|0|1|0|0|0|0|0|0|0|0|0|0|0|0|0|1|1|1|0") +
      "|0|0|0|0|0|0|0|0|0|0|0|0|0|0|0|0|0|0|0";
  assert(parse(before_entry));
  assert(parsed[0] == 1 && parsed[3] == 99999 && parsed[4] == 99999);
  assert(!parse(status + "|0"));
  assert(!parse("kfcfam1" + status.substr(7)));
  assert(!parse("kfcfam2|7" + status.substr(9)));
  assert(!parse("kfcfam2|-1" + status.substr(9)));
  assert(!parse("kfcfam2|42949672960003" + status.substr(9)));
  assert(!parse("kfcfam2|3|0|3|605|4097" + status.substr(22)));
  assert(!parse("kfcfam2|3|0|3|605|1764|90|1|3|1|1|1|0|0|6|1|1|0|2|0|0|2|0|75|16|2|3|4|1|1|1|1" + graph));
  assert(!parse(status.substr(0, status.size() - graph.size()) +
                "|2|3|0|4|1|0|3|5|2|0|6|1|0|7|8|0|2"));
  assert(!parse(status.substr(0, status.rfind('|')) + "|7201"));
  assert(!parse(status + "x"));
  assert(!parse(status.substr(0, status.rfind('|')) + "|100000"));

  const std::string action =
      "kfcact1|1|1|0|1|1|1|0|1|1|1|0|2|2|0|1|0|1|0|0|64|7|11|2|3";
  std::array<std::uint32_t,
      homebrew_tab::kRuntimeFamilyActionFields> action_parsed{};
  const auto parse_action = [&](const std::string &line) {
    std::vector<std::uint16_t> utf16(line.begin(), line.end());
    return homebrew_tab::parse_runtime_family_action_status(
        utf16.data(), static_cast<int>(utf16.size()), action_parsed);
  };
  assert(parse_action(action));
  assert(action_parsed[0] == 1 && action_parsed[7] == 1 &&
         action_parsed[14] == 1 && action_parsed[16] == 1 &&
         action_parsed[19] == 64 && action_parsed[20] == 7 &&
         action_parsed[21] == 11 && action_parsed[22] == 2 &&
         action_parsed[23] == 3);
  assert(!parse_action(action + "|0"));
  assert(!parse_action("kfcact2" + action.substr(7)));
  assert(!parse_action(action.substr(0, action.rfind('|')) + "|65536"));
  assert(!parse_action("kfcact1|1|1|0|1|1|1|0|1|1|1|0|2|2|0|1|0|1|0|0|512|7|11|2|3"));
  assert(!parse_action("kfcact1|1|1|0|1|1|1|0|2|2|0|2|2|0|2|0|1|0|0|64|7|11|2|3"));
  assert(!parse_action(action.substr(0, action.rfind("|7|")) +
                       "|4097|11"));
  assert(!parse_action("kfcact1|-1" + action.substr(9)));

  const std::string route_latency =
      "kfcrtl1|1|1|8|311|405|114|220|3";
  std::array<std::uint32_t,
      homebrew_tab::kRuntimeFamilyRouteLatencyFields> route_parsed{};
  const auto parse_route = [&](const std::string &line) {
    std::vector<std::uint16_t> utf16(line.begin(), line.end());
    return homebrew_tab::parse_runtime_family_route_latency_status(
        utf16.data(), static_cast<int>(utf16.size()), route_parsed);
  };
  assert(parse_route(route_latency));
  assert(route_parsed[0] == 1 && route_parsed[1] == 1 &&
         route_parsed[2] == 8 && route_parsed[3] == 311 &&
         route_parsed[6] == 220 && route_parsed[7] == 3);
  assert(!parse_route(route_latency + "|0"));
  assert(!parse_route("kfcrtl2" + route_latency.substr(7)));
  assert(!parse_route("kfcrtl1|-1" + route_latency.substr(9)));
  assert(!parse_route("kfcrtl1|1|3|8|311|405|114|220|3"));
  assert(!parse_route("kfcrtl1|1|1|8|60001|405|114|220|3"));

  const std::string install =
      "kfcinst1|255|3|1|0|7|6|0|1|0|2|1|1|4|1|0";
  std::array<std::uint32_t,
      homebrew_tab::kRuntimeFamilyInstallFields> install_parsed{};
  const auto parse_install = [&](const std::string &line) {
    std::vector<std::uint16_t> utf16(line.begin(), line.end());
    return homebrew_tab::parse_runtime_family_install_status(
        utf16.data(), static_cast<int>(utf16.size()), install_parsed);
  };
  assert(parse_install(install));
  assert(install_parsed[0] == 255 && install_parsed[9] == 2 &&
         install_parsed[10] == 1 && install_parsed[11] == 1);
  assert(!parse_install(install + "|0"));
  assert(!parse_install("kfcinst2" + install.substr(8)));
  assert(!parse_install(install.substr(0, install.rfind('|')) + "|65536"));
  assert(!parse_install("kfcinst1|256" + install.substr(12)));
  assert(!parse_install("kfcinst1|-1" + install.substr(10)));

  const std::string native_handoff =
      "kfcnh1|1|4|0|1|2|1|3|1|1";
  std::array<std::uint32_t,
      homebrew_tab::kRuntimeNativeHandoffFields> native_parsed{};
  const auto parse_native = [&](const std::string &line) {
    std::vector<std::uint16_t> utf16(line.begin(), line.end());
    return homebrew_tab::parse_runtime_native_handoff_status(
        utf16.data(), static_cast<int>(utf16.size()), native_parsed);
  };
  assert(parse_native(native_handoff));
  assert(native_parsed[0] == 1 && native_parsed[3] == 1 &&
         native_parsed[4] == 2 && native_parsed[6] == 3);
  assert(!parse_native(native_handoff + "|0"));
  assert(!parse_native("kfcnh2" + native_handoff.substr(6)));
  assert(!parse_native("kfcnh1|-1" + native_handoff.substr(8)));
  assert(!parse_native("kfcnh1|1|4|0|2|2|1|3|1"));
  assert(!parse_native("kfcnh1|1|4|0|1|2|1|3|1|2"));
  assert(!parse_native("kfcnh1|1|4|0|1|2|1|3|1|65536"));
}
