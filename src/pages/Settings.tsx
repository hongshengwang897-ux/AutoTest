import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { User, FolderKanban, Bell, Download, Upload, Save, Loader2 } from "lucide-react";
import { settingsService, type SettingsData } from "@/api/services";
import { confirmAction } from "@/components/ConfirmDialog";

const defaults: SettingsData = {
  profile: {
    name: "QA Engineer",
    email: "qa@example.com",
    title: "QA 工程师",
    department: "测试部",
  },
  notifications: {
    executionComplete: true,
    failureOnly: false,
    systemAlerts: true,
    dailyDigest: true,
  },
  maxConcurrency: 5,
  defaultTimeout: 60000,
  retryOnFailure: true,
  maxRetries: 2,
  screenshotOnFailure: true,
  videoRecording: false,
  notifyOnComplete: true,
};

type Tab = "profile" | "workspace" | "notification";

// 服务端返回值与本地默认值做深合并（profile / notifications 逐层覆盖）
function mergeServerSettings(data: SettingsData): SettingsData {
  return {
    ...defaults,
    ...data,
    profile: { ...defaults.profile, ...data.profile },
    notifications: { ...defaults.notifications, ...data.notifications },
  };
}

// 备份文件名：autotest-backup-YYYY-MM-DD.json
function buildBackupFileName() {
  return `autotest-backup-${new Date().toISOString().slice(0, 10)}.json`;
}

// 把任意数据序列化为 JSON 并触发浏览器下载（导出数据备份共用）
function downloadTextFile(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

// 头像文件校验：必须是图片且不超过 1MB
function isAvatarFileValid(file: File) {
  return file.type.startsWith("image/") && file.size <= 1024 * 1024;
}

// 读取头像为 dataURL（尺寸/类型不合法时回调错误文案）
function readAvatar(file: File, onInvalid: () => void, onLoaded: (dataUrl: string) => void) {
  if (!isAvatarFileValid(file)) {
    onInvalid();
    return;
  }
  const reader = new FileReader();
  reader.onload = () => onLoaded(String(reader.result));
  reader.readAsDataURL(file);
}

type MessageSetter = (message: { type: "success" | "error"; text: string } | null) => void;

type ProfileKey = "name" | "email" | "title" | "department";
type NotificationKey = "executionComplete" | "failureOnly" | "systemAlerts";

// 不可变更新头像（dataURL）
function updateAvatar(setSettings: Dispatch<SetStateAction<SettingsData>>, avatar: string) {
  setSettings((prev) => ({ ...prev, profile: { ...prev.profile, avatar } }));
}

// 不可变更新 profile 单个字段
function updateProfileField(setSettings: Dispatch<SetStateAction<SettingsData>>, key: ProfileKey, value: string) {
  setSettings((prev) => ({ ...prev, profile: { ...prev.profile, [key]: value } }));
}

// 不可变更新通知开关（执行完成通知同步联动 notifyOnComplete）
function updateNotificationField(setSettings: Dispatch<SetStateAction<SettingsData>>, key: NotificationKey, checked: boolean) {
  setSettings((prev) => ({
    ...prev,
    notifications: { ...prev.notifications, [key]: checked },
    notifyOnComplete: key === "executionComplete" ? checked : prev.notifyOnComplete,
  }));
}

// 加载设置：拉取服务端数据并合并默认值，失败时写入错误提示
async function loadSettings(deps: {
  setSettings: Dispatch<SetStateAction<SettingsData>>;
  setSavedSettings: (data: SettingsData) => void;
  setLoading: (loading: boolean) => void;
  setMessage: MessageSetter;
}) {
  deps.setLoading(true);
  const res = await settingsService.get();
  if (res.ok) {
    const merged = mergeServerSettings(res.data);
    deps.setSettings(merged);
    deps.setSavedSettings(merged);
  } else {
    deps.setMessage({ type: "error", text: res.error || "设置加载失败" });
  }
  deps.setLoading(false);
}

// 保存设置
async function saveSettings(deps: {
  settings: SettingsData;
  setSaving: (saving: boolean) => void;
  setSavedSettings: (data: SettingsData) => void;
  setMessage: MessageSetter;
}) {
  deps.setSaving(true);
  deps.setMessage(null);
  const res = await settingsService.update(deps.settings);
  deps.setSaving(false);
  if (res.ok) {
    deps.setSavedSettings(deps.settings);
    deps.setMessage({ type: "success", text: "设置已保存" });
  } else {
    deps.setMessage({ type: "error", text: res.error || "保存失败" });
  }
}

// 导出全量数据备份
async function exportSettings(deps: { setMessage: MessageSetter }) {
  deps.setMessage(null);
  const res = await settingsService.exportData();
  if (!res.ok) {
    deps.setMessage({ type: "error", text: res.error || "导出失败" });
    return;
  }
  downloadTextFile(res.data, buildBackupFileName());
  deps.setMessage({ type: "success", text: "数据备份已导出" });
}

// 导入数据备份：解析文件 → 二次确认 → 调用接口 → 重新加载
async function importSettings(deps: {
  file: File;
  setMessage: MessageSetter;
  importRef: { current: HTMLInputElement | null };
  reload: () => Promise<void>;
}) {
  deps.setMessage(null);
  try {
    const parsed = JSON.parse(await deps.file.text()) as Record<string, unknown>;
    if (!await confirmAction({ title: "导入数据备份？", message: "导入会替换备份文件中包含的数据。", detail: "建议先导出当前数据作为备份。", confirmLabel: "确认导入" })) return;
    const res = await settingsService.importData(parsed);
    if (!res.ok) throw new Error(res.error || "导入失败");
    await deps.reload();
    deps.setMessage({ type: "success", text: "数据已导入" });
  } catch (error) {
    deps.setMessage({ type: "error", text: error instanceof Error ? error.message : "备份文件无效" });
  } finally {
    if (deps.importRef.current) deps.importRef.current.value = "";
  }
}

// 顶部提示条（成功/失败）
function MessageBanner({ message }: { message: { type: "success" | "error"; text: string } }) {
  return (
    <div className={`px-4 py-3 rounded-lg border text-sm ${message.type === "success" ? "bg-success/10 border-success/30 text-success" : "bg-danger/10 border-danger/30 text-danger"}`}>{message.text}</div>
  );
}

// 顶部标签页栏：个人资料 / 工作区 / 通知偏好
function TabBar({ activeTab, onSelectTab }: { activeTab: Tab; onSelectTab: (tab: Tab) => void }) {
  const tabs: { key: Tab; label: string; icon: typeof User }[] = [
    { key: "profile", label: "个人资料", icon: User },
    { key: "workspace", label: "工作区", icon: FolderKanban },
    { key: "notification", label: "通知偏好", icon: Bell },
  ];
  return (
    <div className="flex gap-2 border-b border-border/60">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        return (
          <button key={tab.key} onClick={() => onSelectTab(tab.key)} className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 ${activeTab === tab.key ? "border-accent text-accent" : "border-transparent text-text-secondary hover:text-text"}`}>
            <Icon className="w-4 h-4" />{tab.label}
          </button>
        );
      })}
    </div>
  );
}

// 「个人资料」标签页：头像上传与基本信息编辑
function ProfileTab({ profile, onUploadAvatar, onChangeField }: {
  profile: SettingsData["profile"];
  onUploadAvatar: (file: File) => void;
  onChangeField: (key: ProfileKey, value: string) => void;
}) {
  return (
    <div className="card p-6 space-y-6">
      <div className="flex items-center gap-6">
        {profile.avatar ? (
          <img src={profile.avatar} alt="头像" className="w-20 h-20 rounded-full object-cover border border-border" />
        ) : (
          <div className="w-20 h-20 rounded-full bg-accent flex items-center justify-center text-white text-2xl font-bold">{profile.name.slice(0, 2).toUpperCase()}</div>
        )}
        <label className="btn-secondary cursor-pointer">
          <Upload className="w-4 h-4" />上传头像
          <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && onUploadAvatar(e.target.files[0])} />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-4">
        {([
          ["name", "姓名", "text"],
          ["email", "邮箱", "email"],
          ["title", "职位", "text"],
          ["department", "部门", "text"],
        ] as const).map(([key, label, type]) => (
          <label key={key} className="space-y-1.5">
            <span className="text-xs font-medium text-text-tertiary">{label}</span>
            <input type={type} value={profile[key]} onChange={(e) => onChangeField(key, e.target.value)} className="input" />
          </label>
        ))}
      </div>
    </div>
  );
}

// 「工作区」标签页：执行参数与数据管理（导入/导出）
function WorkspaceTab({ settings, setSettings, onExportAll, onImportClick, onImportFile, importRef }: {
  settings: SettingsData;
  setSettings: Dispatch<SetStateAction<SettingsData>>;
  onExportAll: () => void;
  onImportClick: () => void;
  onImportFile: (file: File) => void;
  importRef: { current: HTMLInputElement | null };
}) {
  return (
    <div className="grid grid-cols-2 gap-4">
      <div className="card p-6 space-y-4">
        <h3 className="text-sm font-semibold">执行参数</h3>
        <label className="space-y-1.5 block"><span className="text-xs text-text-tertiary">最大并发数</span><input type="number" min={1} max={50} value={settings.maxConcurrency} onChange={(e) => setSettings((p) => ({ ...p, maxConcurrency: Number(e.target.value) }))} className="input" /></label>
        <label className="space-y-1.5 block"><span className="text-xs text-text-tertiary">默认超时（秒）</span><input type="number" min={1} value={Math.round(settings.defaultTimeout / 1000)} onChange={(e) => setSettings((p) => ({ ...p, defaultTimeout: Number(e.target.value) * 1000 }))} className="input" /></label>
        <label className="space-y-1.5 block"><span className="text-xs text-text-tertiary">失败重试次数</span><input type="number" min={0} max={10} value={settings.maxRetries} onChange={(e) => setSettings((p) => ({ ...p, maxRetries: Number(e.target.value), retryOnFailure: Number(e.target.value) > 0 }))} className="input" /></label>
        <label className="flex items-center justify-between p-3 bg-bg-elevated/50 rounded-lg"><span><span className="text-sm block">用例执行结束自动截图</span><span className="text-xs text-text-tertiary mt-1 block">固定开启，成功和失败均保存</span></span><input type="checkbox" checked disabled className="accent-accent w-4 h-4" /></label>
      </div>
      <div className="card p-6 space-y-3">
        <h3 className="text-sm font-semibold">数据管理</h3>
        <button onClick={onExportAll} className="w-full btn-secondary justify-start"><Download className="w-4 h-4" />导出所有数据</button>
        <button onClick={onImportClick} className="w-full btn-secondary justify-start"><Upload className="w-4 h-4" />导入数据</button>
        <input ref={importRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => e.target.files?.[0] && onImportFile(e.target.files[0])} />
      </div>
    </div>
  );
}

// 「通知偏好」标签页：各类通知开关
function NotificationTab({ notifications, onChange }: {
  notifications: SettingsData["notifications"];
  onChange: (key: NotificationKey, checked: boolean) => void;
}) {
  return (
    <div className="card p-6 space-y-3">
      {([
        ["executionComplete", "执行完成通知", "每次执行完成后发送通知"],
        ["failureOnly", "仅失败时通知", "只在执行失败时发送通知"],
        ["systemAlerts", "异常告警通知", "系统异常时发送紧急通知"],
      ] as const).map(([key, name, desc]) => (
        <label key={key} className="flex items-center justify-between p-3 bg-bg-elevated/50 rounded-lg cursor-pointer">
          <span><span className="block text-sm font-medium">{name}</span><span className="text-xs text-text-tertiary">{desc}</span></span>
          <input type="checkbox" checked={notifications[key]} onChange={(e) => onChange(key, e.target.checked)} className="accent-accent w-4 h-4" />
        </label>
      ))}
    </div>
  );
}

// 底部操作栏：取消 / 保存
function SaveBar({ saving, canSave, onCancel, onSave }: {
  saving: boolean;
  canSave: boolean;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <div className="flex justify-end gap-2">
      <button onClick={onCancel} className="btn-secondary">取消</button>
      <button onClick={onSave} disabled={saving || !canSave} className="btn-primary min-w-[110px]">{saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}{saving ? "保存中" : "保存更改"}</button>
    </div>
  );
}

export default function Settings() {
  const [activeTab, setActiveTab] = useState<Tab>("profile");
  const [settings, setSettings] = useState<SettingsData>(defaults);
  const [savedSettings, setSavedSettings] = useState<SettingsData>(defaults);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const importRef = useRef<HTMLInputElement>(null);

  const load = () => loadSettings({ setSettings, setSavedSettings, setLoading, setMessage });

  useEffect(() => { load(); }, []);

  const save = () => saveSettings({ settings, setSaving, setSavedSettings, setMessage });
  const cancel = () => { setSettings(savedSettings); setMessage(null); };
  const exportAll = () => exportSettings({ setMessage });
  const importAll = (file: File) => importSettings({ file, setMessage, importRef, reload: load });
  const uploadAvatar = (file: File) => readAvatar(file,
    () => setMessage({ type: "error", text: "头像必须是小于 1MB 的图片" }),
    (avatar) => updateAvatar(setSettings, avatar));
  const setProfileField = (key: ProfileKey, value: string) => updateProfileField(setSettings, key, value);
  const setNotificationField = (key: NotificationKey, checked: boolean) => updateNotificationField(setSettings, key, checked);

  if (loading) return <div className="flex items-center justify-center h-64 text-text-tertiary">加载中...</div>;

  return (
    <div className="space-y-6 animate-fade-in max-w-5xl">
      <div>
        <h1 className="text-xl font-bold mb-1">系统设置</h1>
        <p className="text-sm text-text-tertiary">管理个人资料、执行参数和通知偏好</p>
      </div>

      <TabBar activeTab={activeTab} onSelectTab={setActiveTab} />

      {message && <MessageBanner message={message} />}

      {activeTab === "profile" && <ProfileTab profile={settings.profile} onUploadAvatar={uploadAvatar} onChangeField={setProfileField} />}

      {activeTab === "workspace" && <WorkspaceTab settings={settings} setSettings={setSettings} onExportAll={exportAll} onImportClick={() => importRef.current?.click()} onImportFile={importAll} importRef={importRef} />}

      {activeTab === "notification" && <NotificationTab notifications={settings.notifications} onChange={setNotificationField} />}

      <SaveBar saving={saving} canSave={!!settings.profile.name.trim()} onCancel={cancel} onSave={save} />
    </div>
  );
}
