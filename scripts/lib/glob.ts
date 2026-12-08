export function globToRegExp(g: string): RegExp {
  let re = "";
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*") {
      if (g[i + 1] === "*") {
        i++;
        if (g[i + 1] === "/") {
          i++;
          re += "(?:.*/)?";
        } else re += ".*";
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp("^" + re + "$");
}

/** Globs without a slash match the basename at any depth. */
export function matchGlob(glob: string, path: string): boolean {
  const re = globToRegExp(glob);
  if (re.test(path)) return true;
  return !glob.includes("/") && re.test(path.split("/").pop() ?? path);
}
