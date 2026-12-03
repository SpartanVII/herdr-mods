// The prompt library's logic: the stored list, edits, and what the panel shows.
// No Herdr imports, so node can test it. Every edit returns a new array.

const KEY = "prompts";

const isPrompt = (p) => typeof p?.id === "string" && typeof p.name === "string" && typeof p.text === "string";

/** The stored prompts. A missing or unreadable list reads as empty, and
 *  entries without a string id, name and text are left out. */
export function load(storage) {
  try {
    const list = JSON.parse(storage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.filter(isPrompt).map((p) => ({ ...p, favorite: p.favorite === true })) : [];
  } catch {
    return [];
  }
}

export function save(storage, list) {
  storage.setItem(KEY, JSON.stringify(list));
}

/** A prompt needs a name and some text, not just whitespace. */
export const valid = (draft) => Boolean(draft.name?.trim() && draft.text?.trim());

export const add = (list, draft, id) => [...list, { id, name: draft.name.trim(), text: draft.text, favorite: false }];

export const update = (list, id, draft) =>
  list.map((p) => (p.id === id ? { ...p, name: draft.name.trim(), text: draft.text } : p));

export const remove = (list, id) => list.filter((p) => p.id !== id);

export const toggleFavorite = (list, id) => list.map((p) => (p.id === id ? { ...p, favorite: !p.favorite } : p));

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

/** What the list shows for a search: matches in name or text, favorites first, then by name. */
export function visible(list, query) {
  const q = query.trim().toLowerCase();
  const hits = q ? list.filter((p) => p.name.toLowerCase().includes(q) || p.text.toLowerCase().includes(q)) : list;
  return [...hits].sort((a, b) => Number(b.favorite) - Number(a.favorite) || byName(a, b));
}

/** The first line with something on it, for the grey line under the name. */
export const preview = (text) => text.split("\n").map((l) => l.trim()).find(Boolean) ?? "";

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
