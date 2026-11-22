export interface HtmlShape {
  /** How many elements the tree holds. */
  elements: number;
  /** How many elements the longest chain of nested ones holds. */
  depth: number;
}

/**
 * The element count and nesting depth of the tree under `root`, walked without recursion and without a stack of its
 * own: a tree can be hundreds of thousands of levels deep, and a recursive walk would overflow the call stack.
 */
export function shapeOf(root: Node): HtmlShape {
  let elements = 0;
  let deepest = 0;
  let depth = 0;
  let node: Node | null = root.firstChild;
  while (node) {
    if (node.nodeType === 1) {
      elements += 1;
      depth += 1;
      deepest = Math.max(deepest, depth);
      if (node.firstChild) {
        node = node.firstChild;
        continue;
      }
    }
    // A leaf: go to the next sibling, climbing out of every finished parent first.
    for (;;) {
      if (node.nodeType === 1) depth -= 1;
      if (node.nextSibling) {
        node = node.nextSibling;
        break;
      }
      const parent: Node | null = node.parentNode;
      if (!parent || parent === root) return { elements, depth: deepest };
      node = parent;
    }
  }
  return { elements, depth: deepest };
}

/**
 * The shape of what the browser makes of `html`. It is measured on the parsed tree, not on the string, because the
 * string says little about the tree: an unmatched end tag closes nothing, a slash does not close a div, and every
 * comment form changes what follows. The document that `DOMParser` makes is inert: no script in it runs and nothing
 * in it loads.
 */
export function htmlShape(html: string): HtmlShape {
  return shapeOf(new DOMParser().parseFromString(html, 'text/html').documentElement);
}

/**
 * How many start and end tags `html` has: a `<` followed by a letter, or by `/` and a letter. Anything that would
 * count as a tag to the browser counts here, so the number never falls short of the browser's own.
 */
export function countTags(html: string): number {
  let tags = 0;
  let at = html.indexOf('<');
  while (at !== -1) {
    let code = html.charCodeAt(at + 1);
    if (code === 47) code = html.charCodeAt(at + 2);
    // A-Z or a-z
    if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) tags += 1;
    at = html.indexOf('<', at + 1);
  }
  return tags;
}
