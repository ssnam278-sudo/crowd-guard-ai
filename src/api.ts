import { OperatorRole } from './types';

let currentActor = {
  name: 'Aarav Sharma',
  role: 'Control Room Operator' as OperatorRole,
};

export function setOperatorContext(name: string, role: OperatorRole) {
  currentActor = { name, role };
}

export function getOperatorContext() {
  return currentActor;
}

export async function apiFetch<T = any>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'X-Operator-Name': currentActor.name,
    'X-Operator-Role': currentActor.role,
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (init?.body && !(init.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch('/api' + path, { ...init, headers });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      msg = err.detail || err.message || msg;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.json();
}
