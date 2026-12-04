/** Resolve a Markdown target relative to the currently open note.
 * A leading slash is vault-root-relative; "." and ".." are normalized without
 * allowing a link to escape the selected vault.
 */
export function normalizeVaultPath(currentFilePath: string, targetPath: string): string | null {
  const target = targetPath.trim().replace(/\\/g, "/");
  if (!target || target.startsWith("//") || /[\u0000-\u001f]/.test(target)) return null;

  const rooted = target.startsWith("/");
  const parent = parentVaultPath(currentFilePath);
  const segments = rooted || !parent ? [] : parent.split("/");

  for (const segment of target.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (segments.length === 0) return null;
      segments.pop();
      continue;
    }
    // These characters are invalid in Windows file and directory names.
    if (/[<>:"|?*]/.test(segment)) return null;
    segments.push(segment);
  }

  return segments.length ? segments.join("/") : null;
}

export function parentVaultPath(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const separator = normalized.lastIndexOf("/");
  return separator < 0 ? "" : normalized.slice(0, separator);
}

export function remapVaultPath(path: string, oldPrefix: string, newPrefix: string): string {
  if (path === oldPrefix) return newPrefix;
  return path.startsWith(oldPrefix + "/")
    ? newPrefix + path.slice(oldPrefix.length)
    : path;
}
