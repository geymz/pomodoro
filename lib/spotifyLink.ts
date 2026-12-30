export type SpotifyKind = "track" | "album" | "playlist" | "artist";
export type SpotifySelection = { kind: SpotifyKind; id: string; url: string; embedUrl: string };

/** Only construct iframes for exact, public Spotify resources. Never fetch a user-supplied URL. */
export function parseSpotifyLink(value: unknown): SpotifySelection | null {
  if (typeof value !== "string" || value.length > 1024) return null;
  const input = value.trim();
  let match = /^spotify:(track|album|playlist|artist):([A-Za-z0-9]{22})$/.exec(input);
  if (!match) {
    try {
      const url = new URL(input);
      if (url.protocol !== "https:" || url.hostname !== "open.spotify.com" || url.port || url.username || url.password) return null;
      match = /^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:embed\/)?(track|album|playlist|artist)\/([A-Za-z0-9]{22})\/?$/i.exec(url.pathname);
    } catch { return null; }
  }
  if (!match) return null;
  const kind = match[1].toLowerCase() as SpotifyKind;
  const id = match[2];
  const path = kind + "/" + id;
  return { kind, id, url: "https://open.spotify.com/" + path, embedUrl: "https://open.spotify.com/embed/" + path };
}
