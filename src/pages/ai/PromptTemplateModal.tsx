import { useEffect, useState } from "react";
import { Download, Eye } from "lucide-react";
import Modal from "@/components/ui/Modal";
import DataTable, { Tag, TextAction, type Column } from "@/components/ui/DataTable";
import { Button } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import { autotestService } from "@/api/services";
import type { PromptTemplate } from "@/types/autotest";

const TYPE_LABELS: Record<string, string> = {
  general: "通用",
  analysis: "需求评审",
  test_case_execution: "用例执行",
};

interface Props {
  open: boolean;
  onClose: () => void;
  /** 点击「使用」：把模板内容带入新建表单 */
  onUse: (tpl: PromptTemplate) => void;
}

/** 提示词模板库 — 收录自公开测试平台的内置提示词，可一键导入为我的提示词 */
export default function PromptTemplateModal({ open, onClose, onUse }: Props) {
  const [templates, setTemplates] = useState<(PromptTemplate & { id: string })[]>([]);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<(PromptTemplate & { id: string }) | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    autotestService.promptTemplates.list().then((res) => {
      if (res.ok) setTemplates(res.data.items || []);
      else toast.error(res.error || "加载模板失败");
      setLoading(false);
    });
  }, [open]);

  const use = (tpl: PromptTemplate & { id: string }) => {
    onUse(tpl);
    onClose();
  };

  const columns: Column<PromptTemplate & { id: string }>[] = [
    { key: "name", title: "模板名称", width: "w-44", render: (r) => <span className="font-medium text-text">{r.name}</span> },
    { key: "type", title: "类型", align: "center", width: "w-24", render: (r) => <Tag color={r.type === "analysis" ? "orange" : r.type === "test_case_execution" ? "blue" : "gray"}>{TYPE_LABELS[r.type] || r.type}</Tag> },
    { key: "description", title: "描述", render: (r) => <span className="block max-w-md truncate text-text-tertiary">{r.description}</span> },
  ];

  return (
    <>
      <Modal open={open} title="提示词模板库" onClose={onClose} width="max-w-3xl">
        <div className="space-y-3">
          <div className="rounded-lg border border-border/60 bg-bg-elevated/40 p-3 text-[11px] text-text-tertiary">
            收录自公开测试平台的内置提示词，覆盖需求评审（完整性/一致性/可测性/清晰度/逻辑）与用例设计（等价类边界值/场景流程/接口用例）、用例评审。点击「使用」导入为我的提示词，导入后可自由修改。
          </div>
          <DataTable
            columns={columns}
            rows={templates}
            loading={loading}
            emptyText="暂无模板"
            rowActions={(row) => (
              <>
                <TextAction icon={<Eye className="w-3.5 h-3.5" />} label="预览" onClick={() => setPreview(row)} />
                <TextAction icon={<Download className="w-3.5 h-3.5" />} label="使用" onClick={() => use(row)} />
              </>
            )}
          />
        </div>
      </Modal>

      <Modal open={!!preview} title={preview?.name || ""} onClose={() => setPreview(null)} width="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPreview(null)}>关闭</Button>
            <Button onClick={() => preview && use(preview)}>使用该模板</Button>
          </>
        }
      >
        <div className="mb-2 text-xs text-text-tertiary">{preview?.description}</div>
        <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap rounded-lg bg-bg-elevated/50 p-3 font-mono text-[11px] leading-5 text-text-secondary">{preview?.content}</pre>
      </Modal>
    </>
  );
}
