/** 登录态与令牌存取。token 存 localStorage，请求时由 remote.ts 自动带上。 */
export interface AuthUser {
  id: number;
  account: string;
  display_name: string;
  role: 'admin' | 'user' | string;
  status?: string;
}

const TOKEN_KEY = 'vl_token';
const USER_KEY = 'vl_user';

export function getToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setToken(token: string) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    /* ignore */
  }
}

export function getUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

export function setUser(user: AuthUser) {
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    /* ignore */
  }
}

export function clearAuth() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.setItem('userStatus', 'logout');
  } catch {
    /* ignore */
  }
}

export function isAdmin(): boolean {
  return getUser()?.role === 'admin';
}
