'use client';
// Ends the session on this device (POST /api/auth/logout) and shows the lock.
import { LogOut } from 'lucide-react';
import strings from './garden-shell.strings.ko.json';

export default function LogoutButton({ className = 'inline-flex' }: { className?: string }) {
  async function logout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      window.location.replace('/login');
    }
  }
  return (
    <button type="button" onClick={logout} className={`${className} items-center gap-1.5 text-xs font-semibold`} style={{ background: 'none', border: 0, padding: 8, cursor: 'pointer', color: 'inherit' }}>
      <LogOut size={16} aria-hidden="true" />
      {strings.header.logout}
    </button>
  );
}
