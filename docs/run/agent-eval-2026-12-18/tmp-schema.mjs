import fs from "node:fs";
const tools = JSON.parse(fs.readFileSync("C:/谷地工坊rea/docs/run/agent-eval-2026-12-18/tools.json", "utf8"));
for (const n of ["inspect_region","view_map","evaluate_map","find_flat_areas","find_speckle","find_bridge_sites","find_ramp_sites","check_build","get_catalog_item","load_skill","set_annotation","paint_terrain","place_object","undo","redo","run_script","run_app_action"]) {
  const t = tools.find(x => x.name === n);
  console.log("=== " + n + " ===");
  console.log(JSON.stringify(t?.inputSchema || t?.inputSchema || {}).slice(0, 900));
}
const p1 = JSON.parse(fs.readFileSync("C:/谷地工坊rea/docs/run/agent-eval-2026-12-18/p1_summary.json", "utf8"));
const act = p1.misc.find(m => m.name === "list_app_actions");
const list = JSON.parse(act.text);
console.log("\n=== app actions (" + list.length + ") ===");
console.log(list.map(a => a.id + " [" + a.effect + "]").join(", "));
