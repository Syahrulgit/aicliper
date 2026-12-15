import React from 'react';

interface TopBarProps {
  hasVideo: boolean;
  onSelectVideoClick: () => void;
  onResetSession: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  hasVideo,
  onSelectVideoClick,
  onResetSession,
}) => {
  return (
    <header className="bg-[#0B132B] text-white border-b border-white/10">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-8">
        <a
          href="#unggah"
          className="text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#C9A45C]"
        >
          AI Podcast Clipper
        </a>

        <nav
          aria-label="Navigasi utama"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300"
        >
          <a
            href="#unggah"
            className="hover:text-[#E5C98B] transition-colors whitespace-nowrap shrink-0"
          >
            Sumber Podcast
          </a>
          <a
            href="#kandidat"
            className="hover:text-[#E5C98B] transition-colors whitespace-nowrap shrink-0"
          >
            Kandidat Klip
          </a>
          <a
            href="#hasil"
            className="hover:text-[#E5C98B] transition-colors whitespace-nowrap shrink-0"
          >
            Hasil &amp; Unduh
          </a>
        </nav>

        <div className="flex items-center shrink-0">
          {hasVideo ? (
            <button
              type="button"
              onClick={onResetSession}
              className="px-4 py-2 min-h-[40px] text-xs sm:text-sm font-semibold text-[#0B132B] bg-[#C9A45C] hover:bg-[#D6B572] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
            >
              Sesi Baru
            </button>
          ) : (
            <button
              type="button"
              onClick={onSelectVideoClick}
              className="px-4 py-2 min-h-[40px] text-xs sm:text-sm font-semibold text-[#0B132B] bg-[#C9A45C] hover:bg-[#D6B572] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
            >
              Pilih File
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
