import { execFileSync } from "node:child_process";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const target = "refs/heads/module/communications";
const sha = git("rev-parse", "HEAD");
const lines = git("ls-tree", "HEAD:module").split("\n");
for (const [folder, source] of [
  ["server", "apps/api/src/communications"],
  ["web", "apps/web/src/communications"],
]) {
  lines.push(
    "040000 tree " + git("rev-parse", "HEAD:" + source) + "\t" + folder,
  );
}
for (const name of git("ls-tree", "--name-only", "HEAD:apps/api/drizzle").split(
  "\n",
)) {
  if (/^\d+_communications(?:_\w+)?\.sql$/.test(name))
    lines.push(
      "100644 blob " +
        git("rev-parse", "HEAD:apps/api/drizzle/" + name) +
        "\t" +
        name,
    );
}
const tree = execFileSync("git", ["mktree"], {
  input: lines.join("\n") + "\n",
  encoding: "utf8",
}).trim();
const previous = git("ls-remote", "--heads", "origin", target).split(/\s/)[0];
if (previous) {
  git("fetch", "--no-tags", "origin", target);
  if (git("rev-parse", previous + "^{tree}") === tree) {
    console.log("Содержимое модуля уже совпадает", previous);
    process.exit(0);
  }
}
const commit = git(
  "commit-tree",
  tree,
  ...(previous ? ["-p", previous] : []),
  "-m",
  "feat: обновить модуль сообщений из CRM " + sha.slice(0, 12),
);
console.log("Снимок модуля", commit);
if (process.argv.includes("--push"))
  git("push", "origin", commit + ":" + target);
