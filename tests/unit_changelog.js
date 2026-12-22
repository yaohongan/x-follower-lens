// 发版本必须记更新记录:manifest 里的版本号要在 CHANGELOG.md 里有一条
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const v = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8")).version;
const log = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
if (!log.includes(`**${v}**`)) { console.log(`FAIL CHANGELOG.md 里没有 ${v} 这一条`); process.exit(1); }
console.log("PASS unit_changelog");
