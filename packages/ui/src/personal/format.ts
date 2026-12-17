import type { z } from 'zod';
import type { Body } from './types';

export const when = (time?: number) => time ? new Date(time).toLocaleString('ru-RU', { day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' }) : '—';
export const json = (body: Body | z.infer<ReturnType<typeof z.json>>) => JSON.stringify(body, null, 2) ?? '';
export const tokens = (body: Body) => Math.ceil(json(body).length/3);
