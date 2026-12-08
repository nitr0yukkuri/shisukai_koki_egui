import { useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { moveRoute, pushRoute } from "./app/navigation";
import type { Navigation } from "./app/navigation";
import { waitForPracticeCleanup } from "./app/practice-lifecycle";
import { readStoredAccent, readStoredNotifications, readStoredProfile } from "./app/storage";
import type { NavScreen, Screen } from "./app/types";
import { HintDialog } from "./dialogs/HintDialog";
import { ProfileDialog } from "./dialogs/ProfileDialog";
import { EsRegistrationDialog } from "./dialogs/EsRegistrationDialog";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { HistoryPage } from "./pages/HistoryPage";
import { HomePage } from "./pages/HomePage";
import { PracticePage } from "./pages/PracticePage";
import { ReportPage } from "./pages/ReportPage";
import { SettingsPage } from "./pages/SettingsPage";
import type { JobuhanBridge } from "./shared/bridge";
import type { QuestionSource, SessionSummary } from "./shared/types";
import type { GazeStatus } from "./gaze/useGazeAttention";

function bridge(): JobuhanBridge | null {
  return (window as Window & { jobuhan?: JobuhanBridge }).jobuhan ?? null;
}

function App() {
  const [navigation, setNavigation] = useState<Navigation>({ entries: [{ screen: "home" }], position: 0 });
  const currentRoute = navigation.entries[navigation.position];
  const screen = currentRoute.screen;
  const [notice, setNotice] = useState("");
  const [showHint, setShowHint] = useState(false);
  const [interviewNote, setInterviewNote] = useState<{ value: string; storageError: "load" | "save" | null }>(() => {
    try { return { value: window.localStorage.getItem("jobuhan:interview-note") ?? "", storageError: null }; }
    catch { return { value: "", storageError: "load" }; }
  });
  const [question, setQuestion] = useState(0);
  const [newest, setNewest] = useState(true);
  const [accent, setAccent] = useState(readStoredAccent);
  const [notifications, setNotifications] = useState(readStoredNotifications);
  const [profile, setProfile] = useState(readStoredProfile);
  const [showProfile, setShowProfile] = useState(false);
  const [showEsRegistration, setShowEsRegistration] = useState(false);
  const [gazeStatus, setGazeStatus] = useState<GazeStatus>("idle");

  // 練習の履歴。処理側から取り直す。画面を開いたときと、練習を終えたときに読む。
  const [sessions, setSessions] = useState<readonly SessionSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");

  const notify = useCallback((message: string) => setNotice(message), []);

  const loadHistory = useCallback(async () => {
    const api = bridge();
    if (!api) {
      setHistoryError("処理側に繋がっていません。");
      return [] as SessionSummary[];
    }
    setHistoryLoading(true);
    await waitForPracticeCleanup();
    const result = await api.history.list();
    setHistoryLoading(false);
    if (!result.ok) {
      setHistoryError(result.error.message);
      return [] as SessionSummary[];
    }
    setHistoryError("");
    setSessions(result.data);
    return result.data;
  }, []);

  const toggleNotification = (index: number) => setNotifications((current) => current.map((value, item) => item === index ? !value : value));
  const updateInterviewNote = (value: string) => {
    try {
      window.localStorage.setItem("jobuhan:interview-note", value);
      setInterviewNote({ value, storageError: null });
    } catch {
      setInterviewNote({ value, storageError: "save" });
    }
  };

  useEffect(() => {
    try {
      window.localStorage.setItem("jobuhan:accent", accent);
      window.localStorage.setItem("jobuhan:notifications", JSON.stringify(notifications));
      window.localStorage.setItem("jobuhan:profile", JSON.stringify(profile));
    } catch { /* Keep settings usable for the current session when local storage is unavailable. */ }
  }, [accent, notifications, profile]);

  // 履歴の画面に入るたびに読み直す。練習の直後でも最新が出るように。
  useEffect(() => {
    if (screen === "history") void loadHistory();
  }, [screen, loadHistory]);

  const goTo = (next: Screen, sessionId?: number, questionSource?: QuestionSource) => {
    setNavigation((current) => pushRoute(current, next, sessionId, questionSource));
    setNotice("");
  };
  const navigate = (next: NavScreen, questionSource?: QuestionSource) => {
    goTo(next, undefined, questionSource); setNotice("");
    if (next === "solo" || next === "partner") setQuestion(0);
  };
  const moveNavigation = (offset: -1 | 1) => {
    setNotice("");
    setNavigation((current) => moveRoute(current, offset));
  };

  const titles: Record<Screen, string> = {
    home: "一人でできる、面接練習", solo: "一人でできる、面接練習", partner: "誰かと話す、面接練習",
    history: "一人でできる、振り返り・評価", report: "一人でできる、振り返り・評価", settings: "アカウント・環境設定",
  };

  const finish = (sessionId: number) => goTo("report", sessionId);

  return <div className="app-frame" style={{ "--accent": accent } as CSSProperties & { "--accent": string }}>
    <Sidebar screen={screen} onNavigate={navigate} /><div className="app-main"><TopBar title={titles[screen]} canGoBack={navigation.position > 0} canGoForward={navigation.position < navigation.entries.length - 1} goBack={() => moveNavigation(-1)} goForward={() => moveNavigation(1)} showGazeIndicator={screen === "solo"} gazeStatus={gazeStatus} />
      <main className={"app-content screen-" + screen}>
        {screen === "home" && <HomePage go={navigate} onRegisterDocuments={() => setShowEsRegistration(true)} />}
        {(screen === "solo" || screen === "partner") && <PracticePage key={navigation.position} mode={screen} questionSource={currentRoute.questionSource ?? "app"} question={question} setQuestion={setQuestion} setAnswer={() => { /* 回答は処理側が保存するので、画面側では持たない。 */ }} finish={finish} hint={() => setShowHint(true)} notify={notify} onGazeStatusChange={setGazeStatus} />}
        {screen === "history" && <HistoryPage sessions={sessions} loading={historyLoading} error={historyError} newest={newest} setNewest={setNewest} open={(sessionId) => goTo("report", sessionId)} reload={() => void loadHistory()} />}
        {screen === "report" && currentRoute.report && <ReportPage sessionId={currentRoute.report.sessionId} onDeleted={() => { notify("練習を消しました。"); navigate("history"); }} />}
        {screen === "settings" && <SettingsPage accent={accent} setAccent={setAccent} notifications={notifications} toggleNotification={toggleNotification} profile={profile} editProfile={() => setShowProfile(true)} notify={notify} />}
      </main>
    </div>
    {notice && <div className="status-toast" role="status"><span>{notice}</span><button type="button" aria-label="閉じる" onClick={() => setNotice("")}>×</button></div>}
    {showHint && <HintDialog close={() => setShowHint(false)} interviewNote={interviewNote.value} onInterviewNoteChange={updateInterviewNote} storageError={interviewNote.storageError} />}
    {showProfile && <ProfileDialog profile={profile} save={(nextProfile) => { setProfile(nextProfile); setShowProfile(false); }} close={() => setShowProfile(false)} />}
    {showEsRegistration && <EsRegistrationDialog close={() => setShowEsRegistration(false)} notify={notify} />}
  </div>;
}

export default App;
