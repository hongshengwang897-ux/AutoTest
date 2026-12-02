import { wharttestService } from "@/api/services";
import type { CustomFunction } from "@/types/wharttest";
import SimpleCrudPage, { type CrudColumn, type CrudField } from "./SimpleCrudPage";

const columns: CrudColumn<CustomFunction>[] = [
  { key: "name", label: "函数名" },
  { key: "description", label: "描述" },
  { key: "isActive", label: "启用", render: (r) => (r.isActive ? "是" : "否") },
];
const fields: CrudField[] = [
  { key: "name", label: "函数名" },
  { key: "description", label: "描述" },
  { key: "code", label: "Python 代码", type: "textarea", placeholder: "def sign(params):\n    return params" },
  { key: "isActive", label: "启用", type: "checkbox" },
];

/** 页签 7：自定义函数 */
export default function FunctionsManage({ projectId }: { projectId: string }) {
  return (
    <SimpleCrudPage<CustomFunction>
      title="自定义函数"
      projectId={projectId}
      columns={columns}
      fields={fields}
      list={wharttestService.apiFunctions.list}
      create={wharttestService.apiFunctions.create}
      update={wharttestService.apiFunctions.update}
      remove={wharttestService.apiFunctions.remove}
    />
  );
}
