import { useState } from "react";
import { wharttestService } from "@/api/services";
import SimpleCrudPage, { type CrudColumn, type CrudField } from "./SimpleCrudPage";
import type { GlobalHeader, EnvVariable, DbConfig } from "@/types/wharttest";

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

/** 页签 6：环境管理增强 — 全局 Header / 类型化变量 / DB 配置 */
export default function EnvManage({ projectId }: { projectId: string }) {
  const [section, setSection] = useState<"headers" | "variables" | "db">("headers");
  return (
    <div className="h-full flex flex-col">
      <nav className="flex gap-1 mb-3 shrink-0">
        {([["headers", "全局 Header"], ["variables", "环境变量"], ["db", "数据库配置"]] as const).map(([k, label]) => (
          <button key={k} onClick={() => setSection(k)} className={`px-3 py-1.5 rounded text-xs ${section === k ? "bg-accent/15 text-accent" : "text-text-secondary hover:bg-bg-elevated"}`}>{label}</button>
        ))}
      </nav>
      <div className="flex-1 min-h-0">
        {section === "headers" && <SimpleCrudPage<GlobalHeader> title="全局 Header" projectId={projectId} columns={headerColumns} fields={headerFields} list={wharttestService.apiGlobalHeaders.list} create={wharttestService.apiGlobalHeaders.create} update={wharttestService.apiGlobalHeaders.update} remove={wharttestService.apiGlobalHeaders.remove} />}
        {section === "variables" && <SimpleCrudPage<EnvVariable> title="环境变量" projectId={projectId} columns={varColumns} fields={varFields} list={wharttestService.apiEnvVariables.list} create={wharttestService.apiEnvVariables.create} update={wharttestService.apiEnvVariables.update} remove={wharttestService.apiEnvVariables.remove} emptyHint="暂无环境变量。父环境继承请在接口执行时由后端解析。" />}
        {section === "db" && <SimpleCrudPage<DbConfig> title="数据库配置" projectId={projectId} columns={dbColumns} fields={dbFields} list={wharttestService.apiDbConfigs.list} create={wharttestService.apiDbConfigs.create} update={wharttestService.apiDbConfigs.update} remove={wharttestService.apiDbConfigs.remove} />}
      </div>
    </div>
  );
}
