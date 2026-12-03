import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { Field, TextInput, TextArea, Select, Button } from "@/components/ui/Form";
import type { FunctionalTestcase, TestcaseStep, TestcaseModule } from "@/types/autotest";

export const TEST_TYPES = [
  { value: "smoke", label: "冒烟测试" },
  { value: "functional", label: "功能测试" },
  { value: "boundary", label: "边界测试" },
  { value: "exception", label: "异常测试" },
  { value: "permission", label: "权限测试" },
  { value: "security", label: "安全测试" },
  { value: "compatibility", label: "兼容性测试" },
];

export const REVIEW_STATUS_LABELS: Record<string, string> = {
  pending_review: "待审核",
  approved: "通过",
  needs_optimization: "优化",
  optimization_pending_review: "优化待审核",
  unavailable: "不可用",
};

export const LEVELS = ["P0", "P1", "P2", "P3"];

export interface TestcaseFormState {
  name: string;
  moduleId: string;
  testType: string;
  level: string;
  precondition: string;
  notes: string;
  steps: TestcaseStep[];
}

export function emptyTestcaseForm(moduleId = ""): TestcaseFormState {
  return { name: "", moduleId, testType: "functional", level: "P2", precondition: "", notes: "", steps: [{ description: "", expectedResult: "" }] };
}

export function testcaseToForm(tc: FunctionalTestcase): TestcaseFormState {
  return {
    name: tc.name, moduleId: tc.moduleId, testType: tc.testType, level: tc.level,
    precondition: tc.precondition, notes: tc.notes,
    steps: tc.steps.length ? tc.steps.map((s) => ({ description: s.description, expectedResult: s.expectedResult })) : [{ description: "", expectedResult: "" }],
  };
}

interface Props {
  open: boolean;
  editing: FunctionalTestcase | null;
  modules: TestcaseModule[];
  defaultModuleId: string;
  saving: boolean;
  onClose: () => void;
  onSave: (form: TestcaseFormState) => void;
}

/** 用例表单弹窗 — 基本信息 + 步骤（描述/预期）动态编辑 */
export default function TestcaseFormModal({ open, editing, modules, defaultModuleId, saving, onClose, onSave }: Props) {
  const [form, setForm] = useState<TestcaseFormState>(() => emptyTestcaseForm(defaultModuleId));
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setForm(editing ? testcaseToForm(editing) : emptyTestcaseForm(defaultModuleId));
  }, [open, editing, defaultModuleId]);

  const setStep = (idx: number, patch: Partial<TestcaseStep>) => {
    setForm((cur) => ({ ...cur, steps: cur.steps.map((s, i) => (i === idx ? { ...s, ...patch } : s)) }));
  };
  const addStep = () => setForm((cur) => ({ ...cur, steps: [...cur.steps, { description: "", expectedResult: "" }] }));
  const removeStep = (idx: number) => setForm((cur) => ({ ...cur, steps: cur.steps.filter((_, i) => i !== idx) }));

  const save = () => {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = "请输入用例名称";
    if (!form.moduleId) errs.moduleId = "请选择所属模块";
    const steps = form.steps.filter((s) => s.description.trim() || s.expectedResult.trim());
    if (!steps.length) errs.steps = "请至少填写一个步骤";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    onSave({ ...form, name: form.name.trim(), steps });
  };

  return (
    <Modal
      open={open} title={editing ? "编辑用例" : "新建用例"} onClose={onClose} width="max-w-2xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>取消</Button>
          <Button onClick={save} loading={saving}>保存</Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="用例名称" required error={errors.name}>
          <TextInput value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={200} placeholder="如：登录成功-正确密码" />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="所属模块" required error={errors.moduleId}>
            <Select value={form.moduleId} onChange={(e) => setForm({ ...form, moduleId: e.target.value })}>
              <option value="">请选择模块</option>
              {modules.map((m) => <option key={m.id} value={m.id}>{"　".repeat(Math.max(0, m.level - 1))}{m.name}</option>)}
            </Select>
          </Field>
          <Field label="测试类型">
            <Select value={form.testType} onChange={(e) => setForm({ ...form, testType: e.target.value })}>
              {TEST_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </Select>
          </Field>
          <Field label="用例等级">
            <Select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })}>
              {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="前置描述">
          <TextArea value={form.precondition} onChange={(e) => setForm({ ...form, precondition: e.target.value })} rows={2} placeholder="执行该用例前需满足的条件…" />
        </Field>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">测试步骤<span className="text-danger">*</span></span>
            <Button variant="secondary" className="!py-1 !px-2 text-[11px]" onClick={addStep}><Plus className="w-3 h-3" /> 添加步骤</Button>
          </div>
          {errors.steps && <div className="mb-1.5 text-[11px] text-danger">{errors.steps}</div>}
          <div className="space-y-2">
            {form.steps.map((step, idx) => (
              <div key={idx} className="rounded-lg border border-border/60 bg-bg-elevated/30 p-2.5">
                <div className="mb-1.5 flex items-center gap-2">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent/15 text-[10px] font-medium text-accent">{idx + 1}</span>
                  <span className="text-[11px] text-text-tertiary">步骤 {idx + 1}</span>
                  {form.steps.length > 1 && (
                    <button className="ml-auto p-1 text-text-tertiary hover:text-danger" title="删除步骤" onClick={() => removeStep(idx)}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="grid gap-2">
                  <TextArea value={step.description} onChange={(e) => setStep(idx, { description: e.target.value })} rows={2} placeholder="步骤描述（如何操作）…" />
                  <TextArea value={step.expectedResult} onChange={(e) => setStep(idx, { expectedResult: e.target.value })} rows={2} placeholder="预期结果…" />
                </div>
              </div>
            ))}
          </div>
        </div>

        <Field label="备注">
          <TextArea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} />
        </Field>
      </div>
    </Modal>
  );
}
