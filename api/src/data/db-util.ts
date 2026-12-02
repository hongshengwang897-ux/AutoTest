/** 无副作用的 id / 时间工具（供需要与真实 db 实例解耦的模块使用） */
export function createId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function now(): string {
  return new Date().toISOString();
}
