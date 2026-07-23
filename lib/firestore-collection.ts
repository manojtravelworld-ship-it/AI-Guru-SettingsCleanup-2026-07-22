import { jsonStore } from "./json-store";
import { safeStorage } from "./safe-storage";

export const collectionHelpers = <T extends { id: string }>(collectionName: string) => {
  if (typeof window === "undefined") {
    return jsonStore<T>(collectionName);
  }
  
  return {
    get: async (id: string) => safeStorage.get(`${collectionName}:${id}`),
    byId: async (id: string) => safeStorage.get(`${collectionName}:${id}`),
    
    all: async () => {
      const keys = safeStorage.keys(`${collectionName}:`);
      return safeStorage.mget(...keys);
    },
    
    where: async (field: keyof T, value: any) => {
      const all = await collectionHelpers<T>(collectionName).all();
      return all.filter((item: any) => item[field] === value);
    },
    
    create: async (data: Omit<T, 'id'>) => {
      const id = crypto.randomUUID();
      const item = { ...data, id } as T;
      safeStorage.set(`${collectionName}:${id}`, item);
      return item;
    },
    
    update: async (id: string, data: Partial<T>) => {
      const existing = await safeStorage.get(`${collectionName}:${id}`);
      if (!existing) throw new Error("Not found");
      const updated = { ...existing, ...data };
      safeStorage.set(`${collectionName}:${id}`, updated);
      return updated;
    },
    
    delete: async (id: string) => safeStorage.del(`${collectionName}:${id}`),
    remove: async (id: string) => safeStorage.del(`${collectionName}:${id}`),
  };
};
