"use client";
/**
 * Student Settings — the setup room, sitting in the main menu just
 * before Materials.
 *
 * 1) ACTIVATE BRAIN1 — the student's free Gemini API key. The tab opens
 *    Google AI Studio; when the student copies their key and switches
 *    back, the clipboard is read automatically and the key pastes
 *    itself (all handled by the existing GeminiKeySetup component —
 *    reused, not duplicated). Voice guidance narrates the steps in the
 *    student's own language (pre-translated scripts, not machine-
 *    translated on the fly). On success: confetti burst, the tab turns
 *    GREEN, and a spoken + written "Your API key is successfully
 *    pasted. Congratulations!"
 *
 * 2) DOWNLOAD YOUR TEXTBOOK — uses the key the student just entered to
 *    run a REAL web search (Gemini's google_search grounding tool,
 *    lib/student-key.ts → callGeminiClientWithSearch) for the official
 *    free PDF download pages of their textbook. NCERT and the state
 *    SCERTs publish textbooks as free PDFs — this finds the right page.
 *    Every result link comes from the grounding metadata (pages the
 *    model actually consulted), never from its memory alone.
 */
import { useEffect, useRef, useState } from "react";
import {
  Zap, CheckCircle2, BookDown, Loader2, ExternalLink, AlertTriangle, Search, HardDriveDownload, WifiOff,
} from "lucide-react";
import { Card, PageHeader } from "@/components/ui";
import { GeminiKeySetup } from "@/components/GeminiKeySetup";
import { VoiceGuide } from "@/components/VoiceGuide";
import { CelebrationBurst } from "@/components/CelebrationBurst";
import { getSetupVoiceScript } from "@/lib/setup-voice-scripts";
import { getSpeechLang } from "@/lib/web-speech";
import { studentSession } from "@/lib/student-session";
import { studentKey, validateGeminiKey, callGeminiClientWithSearch, type GroundedSource } from "@/lib/student-key";
import { offlineAI, type OfflineStatus } from "@/lib/offline-ai";
import { STUDY_SUBJECTS } from "@/lib/study-material-schema";
import { SUPPORTED_LANGUAGES, getLanguage } from "@/lib/languages";
import { SharedTextbookBrowser } from "@/components/SharedTextbookBrowser";

const BOARDS = [
  { id: "cbse",      label: "CBSE (NCERT)" },
  { id: "kerala",    label: "Kerala State (SCERT)" },
  { id: "tamilnadu", label: "Tamil Nadu" },
  { id: "karnataka", label: "Karnataka" },
];
const CLASSES = Array.from({ length: 12 }, (_, i) => String(i + 1));

export default function StudentSettingsPage() {
  const profile = studentSession.get();
  const languageId = profile?.languageId || "english";
  const script = getSetupVoiceScript(languageId);

  // ── Brain1 state ──
  const [brainActive, setBrainActive] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const [justSaved,   setJustSaved]   = useState(false);
  const [openGeminiKeyRequest, setOpenGeminiKeyRequest] = useState(0);
  useEffect(() => { const key=studentKey.getSaved();if(!key){setBrainActive(false);return;}validateGeminiKey(key).then(validation=>{studentKey.markValidated(key,validation.model);setBrainActive(true);}).catch(()=>setBrainActive(false)); }, []);

  function handleKeySaved() {
    setBrainActive(true);
    setJustSaved(true);
    setCelebrating(true);
    // The spoken congratulations — same pre-translated line the home
    // checklist modal speaks, in the student's own language.
    try {
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(script.geminiKeyDone);
        u.lang = getSpeechLang(languageId);
        u.rate = 0.95;
        window.speechSynthesis.speak(u);
      }
    } catch { /* voice is a bonus, never a blocker */ }
  }

  // ── Brain2: the on-device Qwen model (offline lessons) ──
  const [brain2Status,   setBrain2Status]   = useState<OfflineStatus>("not-downloaded");
  const [brain2Progress, setBrain2Progress] = useState(0);
  useEffect(() => { setBrain2Status(offlineAI.getStatus()); }, []);

  async function downloadBrain2() {
    if (brain2Status === "downloading" || brain2Status === "ready") return;
    setBrain2Status("downloading"); setBrain2Progress(0);
    try {
      await offlineAI.download(pct => setBrain2Progress(pct));
      setBrain2Status("ready");
    } catch {
      setBrain2Status("error");
    }
  }

  // ── Download your textbook ──
  const [tbOpen,    setTbOpen]    = useState(false);
  const [syllabus,  setSyllabus]  = useState(profile?.syllabus || "cbse");
  const [className, setClassName] = useState(
    CLASSES.includes(profile?.grade || "") ? (profile?.grade as string) : "8");
  const [subject,   setSubject]   = useState<string>(STUDY_SUBJECTS[0]);
  const [medium,    setMedium]    = useState(languageId);
  const [searching, setSearching] = useState(false);
  const [tbError,   setTbError]   = useState("");
  const [tbAnswer,  setTbAnswer]  = useState("");
  const [tbSources, setTbSources] = useState<GroundedSource[]>([]);
  const brainRef = useRef<HTMLDivElement>(null);

  function openGeminiByok() {
    setOpenGeminiKeyRequest(request => request + 1);
    requestAnimationFrame(() => brainRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  async function findTextbooks() {
    const key = studentKey.get();
    if (!key) return;
    setSearching(true); setTbError(""); setTbAnswer(""); setTbSources([]);
    try {
      const boardLabel  = BOARDS.find(b => b.id === syllabus)?.label || syllabus;
      const mediumLabel = getLanguage(medium).label;
      const system =
        "You help Indian school students find the OFFICIAL free PDF download pages for their textbooks. " +
        "NCERT (ncert.nic.in) publishes all CBSE textbooks as free PDFs, and state SCERTs (e.g. scert.kerala.gov.in / samagra.kite.kerala.gov.in for Kerala) publish state-syllabus textbooks as free PDFs. " +
        "Use web search to find the exact current download page for the requested class, subject and medium. " +
        "Prefer official government sources. Reply in 3-5 short sentences telling the student exactly where to go and what to click. Do not invent URLs — only refer to pages found by search.";
      const query =
        `Find the official free PDF download page for the ${boardLabel} Class ${className} ${subject} textbook, ${mediumLabel} medium. Where exactly can the student download it?`;
      const { text, sources } = await callGeminiClientWithSearch(system, query, key);
      setTbAnswer(text || "Here are the pages I found:");
      setTbSources(sources);
      if (!text && sources.length === 0) {
        setTbError("The search returned nothing this time — try once more, or search the web yourself.");
      }
    } catch (e: any) {
      setTbError(e.message || "Search failed. Check your internet and try again.");
    } finally {
      setSearching(false);
    }
  }

  return (
    <div>
      {celebrating && <CelebrationBurst onDone={() => setCelebrating(false)} />}

      <PageHeader
        eyebrow="Setup"
        title="Student Settings"
        subtitle="Two things to set up: your free AI key (Brain1), and your textbook PDFs."
      />

      {/* ══ 1) ACTIVATE BRAIN1 ══ */}
      <div id="gemini-byok-keys" className="scroll-mt-32"><Card className="mb-6" >
        <div ref={brainRef} className="mb-3 flex flex-wrap items-center gap-3">
          {/* THE TAB — amber while inactive, turns GREEN once the key is in */}
          <button type="button" onClick={openGeminiByok} aria-label="Open Gemini API key setup" className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 font-mono text-[11px] font-semibold uppercase tracking-wider transition-colors ${
            brainActive
              ? "border-leaf bg-leaf/15 text-leaf hover:bg-leaf/25"
              : "border-marigold/40 bg-marigold/10 text-marigold hover:bg-marigold/20"
          }`}>
            {brainActive ? <CheckCircle2 size={14} /> : <Zap size={14} />}
            {brainActive ? "Brain1 Active" : "Activate Brain1"}
          </button>
          {/* Voice guidance — pre-translated, in the student's language */}
          <VoiceGuide lines={script.geminiKey} languageId={languageId} autoPlay={false} />
        </div>

        {justSaved && (
          <div className="mb-4 rounded-lg border border-leaf bg-leaf/10 p-3 text-sm text-leaf">
            🎉 Your API key is successfully pasted. Congratulations!
          </div>
        )}

        <p className="mb-4 text-xs text-chalkdim leading-relaxed">
          Brain1 is your own free Gemini AI key — it powers your lessons, and it stays on this
          device only. Click the button inside the box below: Google AI Studio opens, you create
          and <b className="text-chalk">copy</b> your key, and when you switch back here it
          pastes itself into the space automatically.
        </p>

        {/* The proven setup flow: AI Studio tab + clipboard auto-detect +
            manual fallback — reused from the home checklist, unchanged. */}
        <GeminiKeySetup onKeySaved={handleKeySaved} openManualRequest={openGeminiKeyRequest} />
      </Card></div>

      {/* ══ 2) DOWNLOAD BRAIN2 — the offline model ══ */}
      <div id="local-model-download" className="scroll-mt-32"><Card className="mb-6">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          {/* THE TAB — mirrors Brain1: amber until downloaded, then green */}
          <button onClick={downloadBrain2} disabled={brain2Status === "downloading" || brain2Status === "ready"}
            className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 font-mono text-[11px] font-semibold uppercase tracking-wider transition-colors ${
              brain2Status === "ready"
                ? "border-leaf bg-leaf/15 text-leaf cursor-default"
                : "border-marigold/40 bg-marigold/10 text-marigold hover:bg-marigold/20"
            }`}>
            {brain2Status === "ready" ? <CheckCircle2 size={14} />
              : brain2Status === "downloading" ? <Loader2 size={14} className="animate-spin" />
              : <HardDriveDownload size={14} />}
            {brain2Status === "ready" ? "Brain2 Ready"
              : brain2Status === "downloading" ? `Downloading… ${brain2Progress}%`
              : "Download Brain2"}
          </button>
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-chalkdim">
            <WifiOff size={11} className="text-marigold" /> works fully offline after download
          </span>
        </div>

        {brain2Status === "downloading" && (
          <div className="mb-3 h-2 w-full overflow-hidden rounded-full bg-board3">
            <div className="h-full bg-marigold transition-all duration-300" style={{ width: `${brain2Progress}%` }} />
          </div>
        )}
        {brain2Status === "error" && (
          <div className="mb-3 rounded-lg border border-terracotta/40 bg-terracotta/10 px-3 py-2 text-xs text-terracotta">
            Download didn't finish — check your connection and tap the button to resume.
          </div>
        )}
        {brain2Status === "ready" && (
          <div className="mb-3 rounded-lg border border-leaf bg-leaf/10 px-3 py-2 text-xs text-leaf">
            🎉 Brain2 is on your phone — lessons and practice now work with no internet at all.
          </div>
        )}

        <p className="text-xs text-chalkdim leading-relaxed">
          Brain2 is a small AI teacher (Qwen 3.5, ~780 MB) that lives ON your phone — when there's
          no network or your Gemini quota runs out, classes keep going. One-time download; use
          Wi-Fi if you can. Phones with 3 GB RAM and above work fine.
        </p>
      </Card></div>

      {/* ══ 3) DOWNLOAD YOUR TEXTBOOK ══ */}
      <div id="pdf-textbook-download" className="scroll-mt-32"><Card className="mb-6">
        <button onClick={() => setTbOpen(v => !v)} className="flex w-full items-center gap-2 text-left">
          <BookDown size={16} className="text-marigold" />
          <div className="font-display text-base text-chalk">Download your textbook</div>
          <span className="ml-auto font-mono text-[10px] text-chalkdim">{tbOpen ? "Hide ▾" : "Open ▸"}</span>
        </button>

        {tbOpen && (
          <div className="mt-4">
            {!brainActive ? (
              <div className="rounded-lg border border-board3 bg-board2 p-4 text-sm text-chalkdim">
                Activate <b className="text-marigold">Brain1</b> above first — your own key is
                what powers the textbook web search.
                <button onClick={() => brainRef.current?.scrollIntoView({ behavior: "smooth" })}
                  className="ml-2 font-mono text-[11px] text-marigold underline underline-offset-2">
                  Go to Brain1 ↑
                </button>
              </div>
            ) : (
              <>
                {/* ── STEP 1: what other students already made — shown
                    BEFORE any web search. One classmate's upload saves
                    the whole class the hunt. ── */}
                <SharedTextbookBrowser
                  board={profile?.syllabus || syllabus}
                  grade={profile?.grade || className}
                  languageId={languageId}
                  email={profile?.email || ""}
                  name={profile?.name}
                />

                <div id="web-search-gemini" className="scroll-mt-32 rounded-lg border border-board3 bg-board/40 p-3">
                  <div className="mb-2 text-sm text-chalk">
                    <b className="text-marigold">Step 2:</b> not there? Search the web for the official PDF.
                  </div>
                <div className="mb-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-chalkdim">Syllabus</div>
                    <select className="w-full rounded-lg border border-board3 bg-board px-2.5 py-2 text-xs text-chalk"
                      value={syllabus} onChange={e => setSyllabus(e.target.value)}>
                      {BOARDS.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-chalkdim">Class</div>
                    <select className="w-full rounded-lg border border-board3 bg-board px-2.5 py-2 text-xs text-chalk"
                      value={className} onChange={e => setClassName(e.target.value)}>
                      {CLASSES.map(c => <option key={c} value={c}>Class {c}</option>)}
                    </select>
                  </div>
                  <div>
                    <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-chalkdim">Subject</div>
                    <select className="w-full rounded-lg border border-board3 bg-board px-2.5 py-2 text-xs text-chalk"
                      value={subject} onChange={e => setSubject(e.target.value)}>
                      {STUDY_SUBJECTS.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                  <div>
                    <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-chalkdim">Medium</div>
                    <select className="w-full rounded-lg border border-board3 bg-board px-2.5 py-2 text-xs text-chalk"
                      value={medium} onChange={e => setMedium(e.target.value)}>
                      {SUPPORTED_LANGUAGES.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
                    </select>
                  </div>
                </div>

                <button onClick={findTextbooks} disabled={searching}
                  className="mb-4 inline-flex items-center gap-2 rounded-lg bg-marigold px-4 py-2.5 font-mono text-[11px] font-semibold text-board hover:bg-marigolddim disabled:opacity-50 transition-colors">
                  {searching
                    ? <><Loader2 size={13} className="animate-spin" /> Searching the web…</>
                    : <><Search size={13} /> Find my textbook PDF pages</>}
                </button>

                {tbError && <div className="mb-3 text-xs text-terracotta">{tbError}</div>}

                {tbAnswer && (
                  <div className="mb-3 rounded-lg border border-board3 bg-board2 p-3.5 text-sm text-chalk leading-relaxed whitespace-pre-wrap">
                    {tbAnswer}
                  </div>
                )}

                {tbSources.length > 0 && (
                  <div className="mb-3 flex flex-col gap-2">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-chalkdim">
                      Download pages found
                    </div>
                    {tbSources.map(s => (
                      <a key={s.uri} href={s.uri} target="_blank" rel="noopener noreferrer"
                        className="flex items-center gap-2.5 rounded-lg border border-board3 bg-board2 p-3 hover:border-marigold/50 transition-colors">
                        <ExternalLink size={13} className="shrink-0 text-marigold" />
                        <span className="min-w-0 flex-1 truncate text-sm text-chalk">{s.title}</span>
                        <span className="shrink-0 font-mono text-[10px] text-chalkdim">open ↗</span>
                      </a>
                    ))}
                  </div>
                )}

                </div>

                {/* The mandated honest warning — always visible in this panel */}
                <div className="flex items-start gap-2.5 rounded-lg border border-marigold/40 bg-marigold/10 p-3 text-xs text-chalkdim leading-relaxed">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0 text-marigold" />
                  <span>
                    <b className="text-marigold">Note:</b> if your textbooks are not available in
                    these sites, search the web in your own way and download the textbook PDF you
                    want to study. Then add it on the{" "}
                    <a href="/study-materials" className="text-marigold underline underline-offset-2">Study Materials</a> page.
                  </span>
                </div>
              </>
            )}
          </div>
        )}
      </Card></div>
    </div>
  );
}
