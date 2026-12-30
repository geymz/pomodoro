"use client";
import {useLanguage} from "@/components/LanguageProvider";
import { memo, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ExternalLink, Link2, Music2, Trash2, Headphones, PauseCircle, Play } from "lucide-react";
import { parseSpotifyLink, type SpotifySelection } from "@/lib/spotifyLink";
import css from "./SpotifyPlayer.module.css";

function SpotifyPlayer({ open }: { open: boolean }) {
 const {t:tr}=useLanguage();
  const [selection, setSelection] = useState<SpotifySelection | null>(null);
  const [draft, setDraft] = useState("");
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const initiated = useRef(false);
  const [suspended, setSuspended] = useState(false);
  // Joining a Spotify Jam is an explicit user action. Unload our local embed before the external link opens.
  // This neither controls Spotify outside Bloomora nor automatically resumes music after leaving.
  useEffect(() => {
    const startRoomMusic = () => flushSync(() => setSuspended(true));
    window.addEventListener("bloomora:room-music-start", startRoomMusic);
    return () => window.removeEventListener("bloomora:room-music-start", startRoomMusic);
  }, []);
  // Start only after the first explicit visit to Music. Closing the menu never unmounts the player.
  useEffect(() => {
    if (!open || initiated.current) return;
    initiated.current = true;
    setLoading(true); setError("");
    fetch("/api/integrations/spotify", { cache: "no-store" })
      .then(async r => { if (!r.ok) throw new Error(); return r.json(); })
      .then(data => { const parsed = parseSpotifyLink(data.url); setSelection(parsed); setDraft(parsed?.url ?? ""); setReady(true); })
      .catch(() => { setError("Your player could not load. Please try again."); initiated.current = false; })
      .finally(() => setLoading(false));
  }, [open, retry]);

  async function save(value: SpotifySelection | null) {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/integrations/spotify", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: value?.url ?? null }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not save player.");
      const parsed = parseSpotifyLink(data.url);
      setSelection(parsed);
      setDraft(parsed?.url ?? "");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save player."); }
    finally { setLoading(false); }
  }
  return (
    <section className={`${css.panel} ${open ? "" : css.closed}`} aria-label={tr("Spotify music player")} aria-hidden={!open}>
      <div className={css.heading}>
        <div className={css.spotifyIcon}><Music2 size={22} strokeWidth={2.2}/></div>
        <div><span className={css.overline}>{tr("YOUR FOCUS SOUNDTRACK")}</span><h2>Spotify</h2></div>
        <a className={css.openLink} href={selection?.url ?? "https://open.spotify.com/"} target="_blank" rel="noopener noreferrer" aria-label={tr("Open Spotify")}><ExternalLink size={16}/></a>
      </div>
      {selection && suspended ? (
        <div className={css.suspended} role="status">
          <PauseCircle size={32} strokeWidth={1.6}/>
          <strong>{tr("Paused for room music","Oda müziği için duraklatıldı")}</strong>
          <span>{tr("Your Spotify link is saved. Resume only when you are finished listening with the room.","Spotify bağlantın kayıtlı. Odada birlikte dinlemeyi bitirdiğinde kişisel oynatıcıyı yeniden aç.")}</span>
          <button className={css.resume} type="button" onClick={() => setSuspended(false)}><Play size={16}/>{tr("Resume personal music","Kişisel müziği yeniden aç")}</button>
        </div>
      ) : selection ? (
        <iframe className={css.embed} title={tr("Spotify player")} src={selection.embedUrl} width="100%" height="352" frameBorder="0" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>
      ) : (
        <div className={css.empty}>
          <Headphones size={30} strokeWidth={1.5}/>
          <strong>{tr("Find your focus rhythm.")}</strong>
          <span>{tr("Choose a favorite playlist, album, artist or song on Spotify.")}</span>
        </div>
      )}
      <form className={css.form} onSubmit={e => { e.preventDefault(); const parsed = parseSpotifyLink(draft); if (!parsed) { setError("Use a link from open.spotify.com or a Spotify URI."); return; } void save(parsed); }}>
        <label htmlFor="spotify-link">{tr("Spotify share link")}</label>
        <div className={css.inputRow}>
          <input id="spotify-link" value={draft} onChange={e => { setDraft(e.target.value); setError(""); }} placeholder={tr("Paste a Spotify link")} required maxLength={1024} autoComplete="off" disabled={!ready || loading}/>
          <button type="submit" disabled={!ready || loading} className={css.save}><Link2 size={16}/> {loading ? tr("Saving.") : selection ? tr("Change") : tr("Add")}</button>
        </div>
      </form>
      {!ready && !loading && error && <button className={css.retry} onClick={() => setRetry(n => n + 1)}>{tr("Retry")}</button>}
      {error && <p role="alert" className={css.error}>{tr(error)}</p>}
      <div className={css.footer}>
        <small>{tr("Playback stays with Spotify. Sign-in, account and browser restrictions may limit full playback.")}</small>
        {selection && <button type="button" onClick={() => void save(null)} disabled={loading} className={css.remove} aria-label={tr("Remove Spotify player")}><Trash2 size={15}/></button>}
      </div>
    </section>
  );
}
export default memo(SpotifyPlayer);
