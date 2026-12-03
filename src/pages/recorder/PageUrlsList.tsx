// ---- 访问过的页面 URL 列表 ----

export function PageUrlsList({ uniquePages }: { uniquePages: string[] }) {
  if (uniquePages.length === 0) return null;
  return (
    <div className="card p-4">
      <h3 className="text-sm font-semibold mb-2">访问的页面 ({uniquePages.length})</h3>
      <div className="flex flex-wrap gap-2">
        {uniquePages.map((u) => (
          <span key={u} className="text-xs px-2 py-1 bg-bg-elevated rounded text-text-secondary truncate max-w-[400px]">
            {u}
          </span>
        ))}
      </div>
    </div>
  );
}
