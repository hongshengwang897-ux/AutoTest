import { describe, it, expect } from "vitest";
import { buildModuleTree, computeLevel, countDescendants, flattenTree } from "../components/ModuleTree";

interface RawNode { id: string; name: string; parentId: string; level?: number; sortOrder?: number }

describe("module tree utilities", () => {
  const nodes: RawNode[] = [
    { id: "a", name: "A", parentId: "" },
    { id: "b", name: "B", parentId: "a" },
    { id: "c", name: "C", parentId: "b" },
    { id: "d", name: "D", parentId: "" },
    { id: "e", name: "E", parentId: "missing" },
  ];

  it("computes level from parent chain", () => {
    expect(computeLevel("a", nodes)).toBe(1);
    expect(computeLevel("b", nodes)).toBe(2);
    expect(computeLevel("c", nodes)).toBe(3);
    expect(computeLevel("e", nodes)).toBe(1); // 孤儿节点视为根
  });

  it("builds a tree with level set and orphans promoted to root", () => {
    const tree = buildModuleTree(nodes);
    expect(tree).toHaveLength(3); // a, d, e
    const a = tree.find((n) => n.id === "a")!;
    expect(a.level).toBe(1);
    expect(a.children[0].id).toBe("b");
    expect(a.children[0].children[0].id).toBe("c");
    expect(a.children[0].children[0].level).toBe(3);
  });

  it("sorts siblings by sortOrder then name", () => {
    const raw: RawNode[] = [
      { id: "z", name: "Z", parentId: "", sortOrder: 20 },
      { id: "y", name: "Y", parentId: "", sortOrder: 10 },
      { id: "x", name: "X", parentId: "", sortOrder: 10 },
    ];
    const tree = buildModuleTree(raw);
    expect(tree.map((n) => n.id)).toEqual(["x", "y", "z"]);
  });

  it("counts descendants and flattens", () => {
    const tree = buildModuleTree(nodes);
    const a = tree.find((n) => n.id === "a")!;
    expect(countDescendants(a)).toBe(2);
    expect(flattenTree(tree).map((n) => n.id)).toContain("c");
  });
});
