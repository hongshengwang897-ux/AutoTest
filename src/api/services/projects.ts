import { get, post, put, del } from "../client";
import { API } from "../endpoints";
import type { Project } from "@/types/wharttest";

export const projectsService = {
  list() {
    return get<{ items: Project[]; total: number }>(API.projects);
  },
  get(id: string) {
    return get<Project>(API.project(id));
  },
  create(data: Partial<Project>) {
    return post<Project>(API.projects, data);
  },
  update(id: string, data: Partial<Project>) {
    return put<Project>(API.project(id), data);
  },
  remove(id: string) {
    return del(API.project(id));
  },
};
