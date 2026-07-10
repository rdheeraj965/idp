import React from 'react';

const ITEMS = [
  { id: 'intro', label: 'The Problem' },
  { id: 'cervical', label: 'Cervical Node' },
  { id: 'thoracic', label: 'Thoracic Node' },
  { id: 'lumbar', label: 'Lumbar Spine' },
  { id: 'foundation', label: 'TinyML + Rules' },
  { id: 'cta', label: 'Live Dashboard' },
];

export default function SectionNav({ active }) {
  const scrollTo = (id) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <nav className="hidden lg:flex fixed left-8 top-1/2 -translate-y-1/2 z-30 flex-col gap-3">
      <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-slate-500 mb-1">
        Follow the Spine
      </p>
      {ITEMS.map((item) => {
        const isActive = active === item.id;
        return (
          <button
            key={item.id}
            onClick={() => scrollTo(item.id)}
            className="group flex items-center gap-3 text-left"
          >
            <span
              className={`h-px transition-all duration-300 ${isActive ? 'w-8 bg-blue-400' : 'w-4 bg-slate-600 group-hover:w-6 group-hover:bg-slate-400'}`}
            />
            <span
              className={`text-xs font-semibold uppercase tracking-wider transition-colors duration-300 ${isActive ? 'text-white' : 'text-slate-600 group-hover:text-slate-300'}`}
            >
              {item.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
