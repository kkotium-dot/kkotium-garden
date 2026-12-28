'use client';
/**
 * PlatformSupplierPicker — cascading combobox
 *
 * Step 1: Select platform  (rose accent)
 * Step 2: Select supplier  (purple accent, filtered to selected platform)
 *
 * - Both steps use the same searchable combobox pattern as the category picker
 * - Hierarchy is visually communicated:  [도매매 DMM]  >  [이현마켓 HV]
 * - When platform changes, supplier resets automatically
 * - Supplier list shows platform code badge to reinforce ownership
 * - Works for 1 item or 100 items (search activates on focus)
 */

import { useState, useMemo, useRef, useEffect } from 'react';
import { ChevronDown, X, Check, Building2, Store } from 'lucide-react';
import ElevatedDropdown from '@/components/common/ElevatedDropdown';

export interface PlatformItem {
  id: string;
  name: string;
  code: string;
}

export interface SupplierItem {
  id: string;
  name: string;
  code: string;
  abbr?: string | null;
  platformId?: string;
  platformCode?: string;
}

// ─── shared styles ────────────────────────────────────────────────────────────
const baseInput =
  'w-full flex items-center justify-between gap-2 px-3 py-2.5 border rounded-none text-sm bg-white transition-all focus:outline-none cursor-pointer select-none';

// Visual shell only — positioning/elevation is handled by ElevatedDropdown
// (portal + fixed + rect-sync), so this no longer needs absolute/z/offset.
const dropdownCls =
  'bg-white border border-[var(--gd-ink)] rounded-none shadow-none overflow-hidden';

// ─── PlatformPicker ───────────────────────────────────────────────────────────
interface PlatformPickerProps {
  platforms: PlatformItem[];
  selectedId: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  /** shown inside the trigger when nothing is selected */
  placeholder?: string;
}

export function PlatformPicker({
  platforms,
  selectedId,
  onChange,
  disabled = false,
  placeholder = '플랫폼 선택',
}: PlatformPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);

  const selected = platforms.find(p => p.id === selectedId) ?? null;

  const filtered = useMemo(() => {
    if (!query.trim()) return platforms;
    const q = query.trim().toLowerCase();
    return platforms.filter(
      p => p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)
    );
  }, [query, platforms]);

  // Outside-click close is handled by ElevatedDropdown (anchor + portal-panel
  // aware), so the dropdown can be portaled out of the clipping USection card.

  const commit = (id: string) => {
    onChange(id);
    setOpen(false);
    setQuery('');
    setActiveIdx(0);
  };

  const handleOpen = () => {
    if (disabled) return;
    setOpen(o => !o);
    if (!open) setTimeout(() => inputRef.current?.focus(), 50);
  };

  return (
    <div ref={wrapRef} className="relative">
      {/* Trigger */}
      <button
        type="button"
        disabled={disabled}
        onClick={handleOpen}
        className={`${baseInput} ${
          open
            ? 'border-[var(--gd-red)] ring-2 ring-[var(--gd-ink)]'
            : selected
            ? 'border-[var(--gd-ink)] bg-[var(--gd-blush)]'
            : 'border-[var(--gd-ink)] hover:border-[var(--gd-ink)]'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          <Building2
            size={14}
            className={selected ? 'text-[var(--gd-red)] shrink-0' : 'text-[var(--gd-ink-62)] shrink-0'}
          />
          {selected ? (
            <span className="flex items-center gap-1.5 min-w-0">
              <span className="text-[var(--gd-ink)] font-medium truncate">{selected.name}</span>
              <span className="text-[11px] font-mono font-bold text-[var(--gd-red)] bg-[var(--gd-blush)] px-1.5 py-0.5 rounded-none shrink-0">
                {selected.code}
              </span>
            </span>
          ) : (
            <span className="text-[var(--gd-ink-62)]">{placeholder}</span>
          )}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {selected && !disabled && (
            <span
              role="button"
              tabIndex={0}
              onClick={e => { e.stopPropagation(); commit(''); }}
              onKeyDown={e => e.key === 'Enter' && (e.stopPropagation(), commit(''))}
              className="text-[var(--gd-ink-62)] hover:text-[var(--gd-red)] transition-colors p-0.5 rounded-none"
            >
              <X size={13} />
            </span>
          )}
          <ChevronDown
            size={14}
            className={`text-[var(--gd-ink-62)] transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </span>
      </button>

      {/* Dropdown — portaled + elevated so it is never clipped by the
          USection card's overflow:hidden (var(--gd-ink)). */}
      <ElevatedDropdown
        anchorRef={wrapRef}
        open={open}
        onClose={() => { setOpen(false); setQuery(''); }}
      >
        <div className={dropdownCls}>
          {/* Search */}
          <div className="px-3 py-2 border-b border-[var(--gd-win-rule)]">
            <input
              ref={inputRef}
              className="w-full text-sm bg-transparent focus:outline-none placeholder-[var(--gd-ink-62)]"
              placeholder="플랫폼 검색..."
              value={query}
              onChange={e => { setQuery(e.target.value); setActiveIdx(0); }}
              onKeyDown={e => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx(i => Math.min(i + 1, filtered.length - 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIdx(i => Math.max(i - 1, 0)); }
                else if (e.key === 'Enter') { e.preventDefault(); if (filtered[activeIdx]) commit(filtered[activeIdx].id); }
                else if (e.key === 'Escape') { setOpen(false); setQuery(''); }
              }}
            />
          </div>

          {/* Clear option */}
          {selectedId && (
            <button
              type="button"
              onClick={() => commit('')}
              className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-[var(--gd-ink-62)] hover:bg-[var(--gd-win-stripe)] border-b border-[var(--gd-win-rule)] transition-colors"
            >
              <X size={12} /> 선택 해제
            </button>
          )}

          {/* List */}
          <div className="max-h-52 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="px-4 py-3 text-sm text-[var(--gd-ink-62)]">일치하는 플랫폼이 없습니다</div>
            ) : (
              filtered.map((p, idx) => {
                const isActive = p.id === selectedId;
                const isHovered = idx === activeIdx;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => commit(p.id)}
                    onMouseEnter={() => setActiveIdx(idx)}
                    className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors ${
                      isHovered ? 'bg-[var(--gd-blush)]' : 'hover:bg-[var(--gd-win-stripe)]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Building2 size={13} className={isActive ? 'text-[var(--gd-red)]' : 'text-[var(--gd-ink-62)]'} />
                      <span className={`truncate ${isActive ? 'font-semibold text-[var(--gd-ink)]' : 'text-[var(--gd-ink)]'}`}>
                        {p.name}
                      </span>
                      <span className="text-[11px] font-mono text-[var(--gd-red)] bg-[var(--gd-blush)] border border-[var(--gd-ink)] px-1.5 py-0.5 rounded-none shrink-0">
                        {p.code}
                      </span>
                    </span>
                    {isActive && <Check size={13} className="text-[var(--gd-red)] shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </ElevatedDropdown>
    </div>
  );
}

// ─── SupplierPicker ───────────────────────────────────────────────────────────
interface SupplierPickerProps {
  suppliers: SupplierItem[];
  selectedId: string;
  onChange: (id: string) => void;
  /** When provided, filters and shows which platform this supplier belongs to */
  selectedPlatform?: PlatformItem | null;
  disabled?: boolean;
  placeholder?: string;
}

export function SupplierPicker({
  suppliers,
  selectedId,
  onChange,
  selectedPlatform,
  disabled = false,
  placeholder = '공급사 선택',
}: SupplierPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);

  // Filter by platform if one is selected
  const platformFiltered = useMemo(() => {
    if (!selectedPlatform) return suppliers;
    return suppliers.filter(
      s => s.platformId === selectedPlatform.id || s.platformCode === selectedPlatform.code
    );
  }, [suppliers, selectedPlatform]);

  const filtered = useMemo(() => {
    if (!query.trim()) return platformFiltered;
    const q = query.trim().toLowerCase();
    return platformFiltered.filter(
      s =>
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        (s.abbr ?? '').toLowerCase().includes(q)
    );
  }, [query, platformFiltered]);

  const selected = suppliers.find(s => s.id === selectedId) ?? null;

  // Auto-clear if platform changed and supplier no longer belongs to it
  useEffect(() => {
    if (!selectedId) return;
    const stillValid = platformFiltered.some(s => s.id === selectedId);
    if (!stillValid) onChange('');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPlatform?.id]);

  // Outside-click close handled by ElevatedDropdown (portal-panel aware).

  const commit = (id: string) => {
    onChange(id);
    setOpen(false);
    setQuery('');
    setActiveIdx(0);
  };

  const handleOpen = () => {
    if (disabled) return;
    setOpen(o => !o);
    if (!open) setTimeout(() => inputRef.current?.focus(), 50);
  };

  return (
    <div ref={wrapRef} className="relative">
      {/* Trigger — platform breadcrumb shown inside trigger hint text, not above it */}
      <button
        type="button"
        disabled={disabled}
        onClick={handleOpen}
        className={`${baseInput} ${
          open
            ? 'border-[var(--gd-ink)] ring-2 ring-[var(--gd-ink)]'
            : selected
            ? 'border-[var(--gd-ink)] bg-white'
            : 'border-[var(--gd-ink)] hover:border-[var(--gd-ink)]'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          <Store
            size={14}
            className={selected ? 'text-[var(--gd-ink)] shrink-0' : 'text-[var(--gd-ink-62)] shrink-0'}
          />
          {selected ? (
            <span className="flex items-center gap-1.5 min-w-0">
              {selectedPlatform && (
                <span className="text-[10px] font-mono text-[var(--gd-red)] bg-[var(--gd-blush)] border border-[var(--gd-ink)] px-1 py-0.5 rounded-none shrink-0">
                  {selectedPlatform.code}
                </span>
              )}
              <span className="text-[var(--gd-ink)] font-medium truncate">{selected.name}</span>
              {selected.abbr && (
                <span className="text-[11px] font-mono font-bold text-[var(--gd-ink)] bg-white px-1.5 py-0.5 rounded-none shrink-0">
                  {selected.abbr}
                </span>
              )}
            </span>
          ) : (
            <span className="text-[var(--gd-ink-62)] text-xs">
              {selectedPlatform
                ? `${selectedPlatform.code} 공급사 선택`
                : placeholder}
            </span>
          )}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {selected && !disabled && (
            <span
              role="button"
              tabIndex={0}
              onClick={e => { e.stopPropagation(); commit(''); }}
              onKeyDown={e => e.key === 'Enter' && (e.stopPropagation(), commit(''))}
              className="text-[var(--gd-ink-62)] hover:text-[var(--gd-red)] transition-colors p-0.5 rounded-none"
            >
              <X size={13} />
            </span>
          )}
          <ChevronDown
            size={14}
            className={`text-[var(--gd-ink-62)] transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </span>
      </button>

      {/* Dropdown — portaled + elevated (#149). */}
      <ElevatedDropdown
        anchorRef={wrapRef}
        open={open}
        onClose={() => { setOpen(false); setQuery(''); }}
      >
        <div className={dropdownCls}>
          {/* Search */}
          <div className="px-3 py-2 border-b border-[var(--gd-win-rule)]">
            <input
              ref={inputRef}
              className="w-full text-sm bg-transparent focus:outline-none placeholder-[var(--gd-ink-62)]"
              placeholder="공급사 검색..."
              value={query}
              onChange={e => { setQuery(e.target.value); setActiveIdx(0); }}
              onKeyDown={e => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx(i => Math.min(i + 1, filtered.length - 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIdx(i => Math.max(i - 1, 0)); }
                else if (e.key === 'Enter') { e.preventDefault(); if (filtered[activeIdx]) commit(filtered[activeIdx].id); }
                else if (e.key === 'Escape') { setOpen(false); setQuery(''); }
              }}
            />
          </div>

          {/* Clear option */}
          {selectedId && (
            <button
              type="button"
              onClick={() => commit('')}
              className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-[var(--gd-ink-62)] hover:bg-[var(--gd-win-stripe)] border-b border-[var(--gd-win-rule)] transition-colors"
            >
              <X size={12} /> 선택 해제
            </button>
          )}

          {/* Platform header if filtered */}
          {selectedPlatform && (
            <div className="px-4 py-1.5 bg-[var(--gd-blush)] border-b border-[var(--gd-ink)] flex items-center gap-2">
              <Building2 size={11} className="text-[var(--gd-red)]" />
              <span className="text-[11px] text-[var(--gd-red)] font-medium">
                {selectedPlatform.name} ({selectedPlatform.code}) 소속
              </span>
            </div>
          )}

          {/* List */}
          <div className="max-h-52 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="px-4 py-3 text-sm text-[var(--gd-ink-62)]">
                {selectedPlatform
                  ? `${selectedPlatform.name}에 등록된 공급사가 없습니다`
                  : '일치하는 공급사가 없습니다'}
              </div>
            ) : (
              filtered.map((s, idx) => {
                const isActive = s.id === selectedId;
                const isHovered = idx === activeIdx;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => commit(s.id)}
                    onMouseEnter={() => setActiveIdx(idx)}
                    className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors ${
                      isHovered ? 'bg-white' : 'hover:bg-[var(--gd-win-stripe)]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Store size={13} className={isActive ? 'text-[var(--gd-ink)]' : 'text-[var(--gd-ink-62)]'} />
                      <span className={`truncate ${isActive ? 'font-semibold text-[var(--gd-ink)]' : 'text-[var(--gd-ink)]'}`}>
                        {s.name}
                      </span>
                      {s.abbr && (
                        <span className="text-[11px] font-mono text-[var(--gd-ink)] bg-white border border-[var(--gd-ink)] px-1.5 py-0.5 rounded-none shrink-0">
                          {s.abbr}
                        </span>
                      )}
                      {/* Show platform code only when not filtered by platform */}
                      {!selectedPlatform && s.platformCode && (
                        <span className="text-[10px] font-mono text-[var(--gd-red)] bg-[var(--gd-blush)] px-1 py-0.5 rounded-none shrink-0">
                          {s.platformCode}
                        </span>
                      )}
                    </span>
                    {isActive && <Check size={13} className="text-[var(--gd-ink)] shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </ElevatedDropdown>
    </div>
  );
}
