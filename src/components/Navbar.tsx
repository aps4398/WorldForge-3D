import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import { AppRoute } from '../types/world';

interface NavbarProps {
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onQuickPlay: () => void;
  activeWorldName?: string;
}

const NAV_ITEMS: { id: AppRoute; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'create', label: 'Create World' },
  { id: 'worlds', label: 'My Worlds' },
  { id: 'editor', label: 'World Editor' },
  { id: 'assets', label: 'Asset Library' },
  { id: 'settings', label: 'Settings' },
];

export function Navbar({ route, onNavigate, onQuickPlay }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="relative z-40 h-16 border-b border-white/10 bg-[#0b0e14]">
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-8 px-6">
        <button
          onClick={() => onNavigate('home')}
          className="font-display text-lg font-semibold tracking-tight text-[#f4f6fa] whitespace-nowrap shrink-0 cursor-pointer hover:text-[#f5b351] transition-colors"
        >
          WorldForge AI
        </button>

        <nav className="hidden md:flex items-center gap-6">
          {NAV_ITEMS.map((item) => {
            const active = route === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onNavigate(item.id)}
                className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'text-[#f5b351]'
                    : 'text-[#9aa4b5] hover:text-[#eef1f6]'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute inset-x-0 -bottom-[21px] h-[2px] bg-[#e59a38]" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={onQuickPlay}
            className="hidden sm:inline-flex items-center justify-center rounded-md bg-[#e59a38] px-4 py-2 text-xs font-semibold text-[#0b0e14] whitespace-nowrap shrink-0 cursor-pointer hover:bg-[#f5b351] transition-colors"
          >
            Play Kingdom
          </button>
          <button
            onClick={() => setMobileOpen((v) => !v)}
            className="inline-flex md:hidden items-center justify-center rounded-md p-2 text-[#cbd5e1] hover:bg-white/5 cursor-pointer"
            aria-label="Toggle navigation"
          >
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-b border-white/10 bg-[#0e1219] px-6 py-4 space-y-2">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              onClick={() => {
                onNavigate(item.id);
                setMobileOpen(false);
              }}
              className={`block w-full text-left py-2 text-sm font-medium cursor-pointer ${
                route === item.id ? 'text-[#f5b351]' : 'text-[#b6c0d1]'
              }`}
            >
              {item.label}
            </button>
          ))}
          <button
            onClick={() => {
              onQuickPlay();
              setMobileOpen(false);
            }}
            className="mt-2 w-full rounded-md bg-[#e59a38] px-4 py-2.5 text-sm font-semibold text-[#0b0e14] cursor-pointer"
          >
            Play Kingdom
          </button>
        </div>
      )}
    </header>
  );
}
