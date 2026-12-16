import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import type { PublicPage } from '../../types/os';
import { HomePage } from './HomePage';
import {
  AboutPage,
  CareersPage,
  ContactPage,
  LoginPage,
  PortfolioPage,
  ServicesPage,
} from './SecondaryPublicPages';

interface PublicSiteProps {
  page: PublicPage;
  onNavigate: (page: PublicPage) => void;
  isAuthenticated: boolean;
  onEnterOs: () => void;
  authLoading: boolean;
  authError: string | null;
  onGoogleSignIn: () => Promise<void>;
}

const NAV_LINKS: Array<{ page: PublicPage; label: string }> = [
  { page: 'about', label: 'About' },
  { page: 'services', label: 'Services' },
  { page: 'portfolio', label: 'Portfolio' },
  { page: 'careers', label: 'Careers' },
  { page: 'contact', label: 'Contact' },
];

export function PublicSite({
  page,
  onNavigate,
  isAuthenticated,
  onEnterOs,
  authLoading,
  authError,
  onGoogleSignIn,
}: PublicSiteProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNav = (target: PublicPage) => {
    onNavigate(target);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#090A0C] text-[#F4F5F7]">
      {/* Strict 3-Zone Top Bar Contract with User Logo */}
      <header className="sticky top-0 z-40 bg-[#090A0C]/90 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Lockup */}
          <button
            type="button"
            onClick={() => handleNav('home')}
            className="inline-flex items-center gap-3 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <img
              src="/assets/aistudio/logo_9b03dbc3.png"
              alt="Motionexa"
              className="w-8 h-8 rounded-lg object-cover border border-white/15"
            />
            <span className="font-display text-base font-bold tracking-tight text-[#F4F5F7]">
              MOTIONEXA
            </span>
          </button>

          {/* Zone 2: 5 concise single-line text links */}
          <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
            {NAV_LINKS.map((item) => (
              <button
                key={item.page}
                type="button"
                onClick={() => handleNav(item.page)}
                className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  page === item.page
                    ? 'text-[#F4F5F7] underline underline-offset-8 decoration-[#F4F5F7] decoration-1'
                    : 'text-[#A1A8B6] hover:text-[#F4F5F7]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => (isAuthenticated ? onEnterOs() : handleNav('login'))}
              className="hidden sm:inline-flex items-center justify-center px-4 py-2 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAuthenticated ? 'Open OS' : 'Sign In'}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle menu"
              className="md:hidden p-2 text-[#A1A8B6] hover:text-[#F4F5F7] rounded-lg border border-white/[0.12] cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-white/[0.08] bg-[#0E1014] px-6 py-4 space-y-2">
            {NAV_LINKS.map((item) => (
              <button
                key={item.page}
                type="button"
                onClick={() => handleNav(item.page)}
                className={`block w-full text-left py-2.5 text-sm font-medium ${
                  page === item.page ? 'text-[#F4F5F7]' : 'text-[#A1A8B6]'
                }`}
              >
                {item.label}
              </button>
            ))}
            <div className="pt-3 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => (isAuthenticated ? onEnterOs() : handleNav('login'))}
                className="w-full px-4 py-2.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-sm rounded-lg"
              >
                {isAuthenticated ? 'Open Motionexa OS' : 'Sign In to OS'}
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">
        {page === 'home' && (
          <HomePage
            onNavigate={handleNav}
            isAuthenticated={isAuthenticated}
            onEnterOs={onEnterOs}
          />
        )}
        {page === 'about' && <AboutPage onNavigate={handleNav} />}
        {page === 'services' && <ServicesPage onNavigate={handleNav} />}
        {page === 'portfolio' && <PortfolioPage onNavigate={handleNav} />}
        {page === 'careers' && <CareersPage />}
        {page === 'contact' && <ContactPage />}
        {page === 'login' && (
          <LoginPage
            loading={authLoading}
            authError={authError}
            onGoogleSignIn={onGoogleSignIn}
          />
        )}
      </main>

      {/* Quiet Minimal Footer with Logo */}
      <footer className="border-t border-white/[0.08] bg-[#0E1014]">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-12 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="flex items-center gap-3.5">
            <img
              src="/assets/aistudio/logo_9b03dbc3.png"
              alt="Motionexa"
              className="w-9 h-9 rounded-lg object-cover border border-white/15 shrink-0"
            />
            <div>
              <p className="font-display text-sm font-bold text-[#F4F5F7] tracking-tight">
                MOTIONEXA
              </p>
              <p className="mt-0.5 text-xs text-[#7B8494]">
                Motionexa Agency · Video Editing, Design &amp; Creative Operations
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-[#A1A8B6]">
            {NAV_LINKS.map((item) => (
              <button
                key={item.page}
                type="button"
                onClick={() => handleNav(item.page)}
                className="hover:text-[#F4F5F7] transition-colors cursor-pointer"
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => (isAuthenticated ? onEnterOs() : handleNav('login'))}
              className="text-[#F4F5F7] hover:text-white font-semibold transition-colors cursor-pointer"
            >
              {isAuthenticated ? 'Open OS' : 'OS Login'}
            </button>
          </div>
          <p className="text-xs text-[#5A6270]">
            © {new Date().getFullYear()} Motionexa Agency. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}
