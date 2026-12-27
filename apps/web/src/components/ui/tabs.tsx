import { NavLink } from 'react-router';

/** Tabs that are links, so every tab has an address. */
export function TabLinks({ label, tabs }: { label: string; tabs: { to: string; label: string; end?: boolean }[] }) {
  return (
    <nav aria-label={label} className="mb-5 flex gap-1 overflow-x-auto border-b border-border">
      {tabs.map((t) => (
        <NavLink key={t.to} to={t.to} end={t.end}
          className={({ isActive }) => `-mb-px border-b-2 px-3 py-2.5 font-medium whitespace-nowrap transition-colors duration-150 outline-offset-[-2px] ${isActive ? 'border-primary text-text' : 'border-transparent text-muted hover:text-text'}`}>
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
