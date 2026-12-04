import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { autotestService, environmentsService } from "@/api/services";
import SimpleCrudPage, { type CrudColumn, type CrudField } from "./SimpleCrudPage";
import type { GlobalHeader, EnvVariable, DbConfig } from "@/types/autotest";
import { toast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/Form";

const headerColumns: CrudColumn<GlobalHeader>[] = [
  { key: "name", label: "Header 名" },
  { key: "value", label: "值" },
  { key: "isEnabled", label: "启用", render: (r) => (r.isEnabled ? "是" : "否") },
];
const headerFields: CrudField[] = [
  { key: "name", label: "Header 名" },
  { key: "value", label: "值" },
  { key: "description", label: "描述" },
  { key: "isEnabled", label: "启用", type: "checkbox" },
];
const varColumns: CrudColumn<EnvVariable>[] = [
  { key: "name", label: "变量名" },
  { key: "type", label: "类型" },
  { key: "value", label: "值", render: (r) => (r.isSensitive ? "••••••" : r.value) },
];
const varFields: CrudField[] = [
  { key: "name", label: "变量名" },
  { key: "value", label: "值" },
  { key: "type", label: "类型", type: "select", options: ["string", "integer", "float", "boolean", "json", "list", "dict"].map((t) => ({ value: t, label: t })) },
  { key: "description", label: "描述" },
  { key: "isSensitive", label: "敏感", type: "checkbox" },
  { key: "environmentId", label: "所属环境 ID" },
];
const dbColumns: CrudColumn<DbConfig>[] = [
  { key: "name", label: "配置名" }, { key: "dbType", label: "类型" },
  { key: "host", label: "主机" }, { key: "database", label: "数据库" },
];
const dbFields: CrudField[] = [
  { key: "name", label: "配置名" },
  { key: "dbType", label: "类型", type: "select", options: ["mysql", "postgresql", "oracle"].map((t) => ({ value: t, label: t })) },
  { key: "host", label: "主机" }, { key: "port", label: "端口", type: "number" },
  { key: "username", label: "用户名" }, { key: "password", label: "密码" },
  { key: "database", label: "数据库" }, { key: "charset", label: "字符集" },
  { key: "isActive", label: "启用", type: "checkbox" },
];

/** 页签 6：环境管理增强 — 全局 Header / 类型化变量 / DB 配置 + Postman 环境导入 */
export default function EnvManage({ projectId }: { projectId: string }) {
  const [section, setSection] = useState<"headers" | "variables" | "db">("headers");
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 导入 Postman 环境变量：复用 /api/environments/import/postman（创建环境 + 变量落 api_env_variables）
  const importPostman = async (file: File | undefined) => {
    if (!file) { toast.warning("请先选择 Postman 环境文件（.json）"); return; }
    setImporting(true);
    try {
      const text = await file.text();
      let collection: unknown;
      try { collection = JSON.parse(text); }
      catch { toast.error("文件不是合法 JSON"); return; }
      const res = await environmentsService.importPostman(collection, "api", projectId);
      if (!res.ok) { toast.error(res.error || "导入 Postman 环境失败"); return; }
      const d = res.data;
      const parts = [`新增 ${d?.imported ?? 0} 个环境`];
      if (d?.updated) parts.push(`更新 ${d.updated} 个`);
      if (d?.skipped) parts.push(`跳过 ${d.skipped} 个`);
      toast.success(`Postman 环境导入成功：${parts.join("，")}`);
      if (d?.warnings?.length) toast.info(d.warnings.slice(0, 3).join("；"));
    } catch (err: any) {
      toast.error(err?.message || "导入 Postman 环境失败");
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="h-full flex flex-col">
      <nav className="flex gap-1 mb-3 shrink-0 items-center">
        {([["headers", "全局 Header"], ["variables", "环境变量"], ["db", "数据库配置"]] as const).map(([k, label]) => (
          <button key={k} onClick={() => setSection(k)} className={`px-3 py-1.5 rounded text-xs ${section === k ? "bg-accent/15 text-accent" : "text-text-secondary hover:bg-bg-elevated"}`}>{label}</button>
        ))}
        <span className="flex-1" />
        {/* Postman 环境变量导入：文件选择后走 /api/environments/import/postman，环境+变量均落盘 */}
        <input ref={fileInputRef} type="file" accept=".json,application/json" className="hidden"
          onChange={(e) => void importPostman(e.target.files?.[0])} />
        <Button variant="secondary" onClick={() => fileInputRef.current?.click()} loading={importing} className="!py-1.5 !px-2.5" title="导入 Postman 环境导出 JSON（单环境或多环境数组）">
          <Upload className="w-3.5 h-3.5" /> 导入 Postman 环境
        </Button>
      </nav>
      <div className="flex-1 min-h-0">
        {section === "headers" && <SimpleCrudPage<GlobalHeader> title="全局 Header" projectId={projectId} columns={headerColumns} fields={headerFields} list={autotestService.apiGlobalHeaders.list} create={autotestService.apiGlobalHeaders.create} update={autotestService.apiGlobalHeaders.update} remove={autotestService.apiGlobalHeaders.remove} />}
        {section === "variables" && <SimpleCrudPage<EnvVariable> title="环境变量" projectId={projectId} columns={varColumns} fields={varFields} list={autotestService.apiEnvVariables.list} create={autotestService.apiEnvVariables.create} update={autotestService.apiEnvVariables.update} remove={autotestService.apiEnvVariables.remove} emptyHint="暂无环境变量。父环境继承请在接口执行时由后端解析。" />}
        {section === "db" && <SimpleCrudPage<DbConfig> title="数据库配置" projectId={projectId} columns={dbColumns} fields={dbFields} list={autotestService.apiDbConfigs.list} create={autotestService.apiDbConfigs.create} update={autotestService.apiDbConfigs.update} remove={autotestService.apiDbConfigs.remove} />}
      </div>
    </div>
  );
}
