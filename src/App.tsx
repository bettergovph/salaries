import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Building2,
  Calendar,
  ChevronDown,
  Code2,
  ExternalLink,
  FileText,
  Info,
  Layers,
  MapPin,
  Menu,
  PieChart,
  Users,
  X,
} from 'lucide-react';
import { useRosaData } from './hooks/useRosaData';
import type { OfficialRecord } from './types';
import { fmtInt, fmtPhpCompact } from './utils/format';
import { buildR2Url } from './utils/r2';
import {
  parseRoute,
  routeToPath,
  slugifyName,
  updateDocumentMeta,
  type AppRoute,
} from './utils/router';
import { OverviewTab } from './components/OverviewTab';
import { YearView, type YearSubTab } from './components/YearView';
import { DepartmentsTab } from './components/DepartmentsTab';
import { DepartmentPage } from './components/DepartmentPage';
import { OfficialsTab } from './components/OfficialsTab';
import { OfficialPage } from './components/OfficialPage';
import { SectorsTiersTab } from './components/SectorsTiersTab';
import { ComponentsIndirectTab } from './components/ComponentsIndirectTab';
import { RegionsTab } from './components/RegionsTab';
import { SourcesTab } from './components/SourcesTab';
import { MethodologyTab } from './components/MethodologyTab';

const PRIMARY_TABS = [
  { id: 'overview', label: 'Global Overview', path: '/', icon: BarChart3 },
  { id: 'year', label: 'By Year', path: '/year/2024', icon: Calendar },
  { id: 'departments', label: 'Directory', path: '/agencies', icon: Building2 },
  { id: 'officials', label: 'People', path: '/people', icon: Users },
  { id: 'sectors', label: 'Sectors & Tiers', path: '/sectors', icon: Layers },
  { id: 'components', label: 'Pay Mix & Indirect', path: '/pay-mix', icon: PieChart },
  { id: 'regions', label: 'Regions', path: '/regions', icon: MapPin },
] as const;

type NavTabId = (typeof PRIMARY_TABS)[number]['id'] | 'sources' | 'methodology';

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? parseRoute(window.location.pathname) : { view: 'overview' }
  );
  const [activeYear, setActiveYear] = useState<number>(() => {
    const init: AppRoute =
      typeof window !== 'undefined' ? parseRoute(window.location.pathname) : { view: 'overview' };
    return init.view === 'year' ? init.year : 2024;
  });
  const [yearSubTab, setYearSubTab] = useState<YearSubTab>('summary');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const navTabsRef = useRef<HTMLElement | null>(null);
  const aboutMenuRef = useRef<HTMLDivElement | null>(null);
  const aboutHoverTimer = useRef<number | null>(null);

  const navigate = useCallback((next: AppRoute, replace = false) => {
    setRoute(next);
    setMobileMenuOpen(false);
    setAboutOpen(false);
    if (next.view === 'year') {
      setActiveYear(next.year);
    }
    const targetPath = routeToPath(next);
    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      if (replace) {
        window.history.replaceState(null, '', targetPath);
      } else {
        window.history.pushState(null, '', targetPath);
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseRoute(window.location.pathname);
      setRoute(parsed);
      if (parsed.view === 'year') {
        setActiveYear(parsed.year);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const needPeople = route.view === 'officials' || route.view === 'person';

  const {
    overview,
    departments,
    sourcesData,
    yearData,
    people,
    loadingBase,
    loadingYear,
    loadingPeople,
    error,
  } = useRosaData(activeYear, needPeople);

  const activeDepartment = useMemo(() => {
    if (route.view !== 'department') return null;
    return departments.find((d) => d.slug === route.slug) ?? null;
  }, [route, departments]);

  const activePerson = useMemo(() => {
    if (route.view !== 'person' || !people) return null;
    return people.find((p) => p.slug === route.slug) ?? null;
  }, [route, people]);

  const yearsDesc = useMemo(
    () => (overview?.years ? overview.years.slice().reverse() : [2024]),
    [overview]
  );

  const activeYearPdfUrl = useMemo(() => {
    if (!sourcesData) return undefined;
    const doc = sourcesData.documents.find((d) => d.year === activeYear);
    return doc ? buildR2Url(doc.r2Key, sourcesData.defaultR2BaseUrl) : undefined;
  }, [sourcesData, activeYear]);

  const openNavTab = useCallback(
    (tabId: NavTabId) => {
      switch (tabId) {
        case 'overview':
          navigate({ view: 'overview' });
          break;
        case 'year':
          setYearSubTab('summary');
          navigate({ view: 'year', year: activeYear });
          break;
        case 'departments':
          navigate({ view: 'departments' });
          break;
        case 'officials':
          navigate({ view: 'officials' });
          break;
        case 'sectors':
          navigate({ view: 'sectors' });
          break;
        case 'components':
          navigate({ view: 'components' });
          break;
        case 'regions':
          navigate({ view: 'regions' });
          break;
        case 'sources':
          navigate({ view: 'sources' });
          break;
        case 'methodology':
          navigate({ view: 'methodology' });
          break;
      }
    },
    [navigate, activeYear]
  );

  const openYearView = useCallback(
    (yr: number, subTab: YearSubTab = 'summary') => {
      setYearSubTab(subTab);
      setActiveYear(yr);
      navigate({ view: 'year', year: yr });
    },
    [navigate]
  );

  const openDepartment = useCallback(
    (slug: string) => {
      navigate({ view: 'department', slug });
    },
    [navigate]
  );

  const openPerson = useCallback(
    (slug: string) => {
      navigate({ view: 'person', slug });
    },
    [navigate]
  );

  const openPersonByName = useCallback(
    (name: string) => {
      if (people) {
        const upper = name.trim().toUpperCase();
        const found = people.find((p) => p.name.toUpperCase() === upper);
        if (found) {
          navigate({ view: 'person', slug: found.slug });
          return;
        }
      }
      navigate({ view: 'person', slug: slugifyName(name) });
    },
    [people, navigate]
  );

  const handleSelectOfficialRecord = useCallback(
    (off: OfficialRecord) => {
      openPersonByName(off.name);
    },
    [openPersonByName]
  );

  const activeNavTab: NavTabId = useMemo(() => {
    if (route.view === 'department') return 'departments';
    if (route.view === 'person') return 'officials';
    return route.view;
  }, [route.view]);

  // Close About dropdown on outside click or Escape
  useEffect(() => {
    if (!aboutOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (aboutMenuRef.current && !aboutMenuRef.current.contains(e.target as Node)) {
        setAboutOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAboutOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [aboutOpen]);

  const isAboutActive = activeNavTab === 'sources' || activeNavTab === 'methodology';

  const handleAboutEnter = () => {
    if (aboutHoverTimer.current) {
      window.clearTimeout(aboutHoverTimer.current);
      aboutHoverTimer.current = null;
    }
    setAboutOpen(true);
  };

  const handleAboutLeave = () => {
    if (aboutHoverTimer.current) window.clearTimeout(aboutHoverTimer.current);
    aboutHoverTimer.current = window.setTimeout(() => setAboutOpen(false), 140);
  };

  // Keep the active tab scrolled into view on narrow mobile viewports
  useEffect(() => {
    const navEl = navTabsRef.current;
    if (!navEl) return;
    const activeEl = navEl.querySelector('.nav-tab.active') as HTMLElement | null;
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    }
  }, [activeNavTab]);

  const mastheadContent = useMemo(() => {
    if (route.view === 'department' && activeDepartment) {
      return {
        metaLeft: `COMMISSION ON AUDIT · ${activeDepartment.sector.toUpperCase()} · AGENCY PROFILE`,
        metaRight: `YEARS ${activeDepartment.firstYear}–${activeDepartment.lastYear} · ${fmtInt(activeDepartment.totalRecords)} OFFICIAL-YEAR ROLES`,
        title: activeDepartment.agency,
        lede: `Audited COA ROSA compensation for principal officers, executives, and governing board members of ${activeDepartment.agency} (${activeDepartment.firstYear}–${activeDepartment.lastYear}). Total reported officials payout: ${fmtPhpCompact(activeDepartment.totalAll)}.`,
      };
    }
    if (route.view === 'person' && activePerson) {
      return {
        metaLeft: `COMMISSION ON AUDIT · GOVERNMENT OFFICIAL PROFILE`,
        metaRight: `YEARS ${activePerson.firstYear}–${activePerson.lastYear} · ${activePerson.yearsCount} ANNUAL ${activePerson.yearsCount === 1 ? 'REPORT' : 'REPORTS'}`,
        title: activePerson.name,
        lede: `${activePerson.position || activePerson.tier}${activePerson.agency ? ` · ${activePerson.agency}` : ''}. Cumulative COA ROSA direct compensation reported across ${activePerson.yearsCount} ${activePerson.yearsCount === 1 ? 'year' : 'years'}: ${fmtPhpCompact(activePerson.total)} (gross of tax).`,
      };
    }
    if (route.view === 'year') {
      return {
        metaLeft: 'COMMISSION ON AUDIT · ANNUAL REPORT · MOSTLY OFFICIALS',
        metaRight: `YEAR ${activeYear} ANNUAL REPORT`,
        title: `Year ${activeYear} — Salaries and Allowances`,
        lede: `Audited compensation reported for Year ${activeYear} covering principal officers, executives, and governing board members across agencies, pay components, and indirect benefits.`,
      };
    }
    if (route.view === 'departments') {
      return {
        metaLeft: 'COMMISSION ON AUDIT · DIRECTORY',
        metaRight: `${fmtInt(departments.length || 1549)} AGENCIES · YEARS 2009–2024`,
        title: 'Directory — Departments & Agencies',
        lede: 'Browse dedicated compensation pages for National Government Agencies, GOCCs, Water Districts, and State Universities & Colleges. Figures cover senior officials and governing board members reported in COA ROSA.',
      };
    }
    if (route.view === 'officials') {
      return {
        metaLeft: 'COMMISSION ON AUDIT · GOVERNMENT OFFICIALS DIRECTORY',
        metaRight: `${people ? fmtInt(people.length) : '40,836'} OFFICIALS · YEARS 2009–2024`,
        title: 'People Directory — Government Officials (2009–2024)',
        lede: 'Search all government officials reported in COA ROSA across 16 annual reports by name, agency, acronym, position, or sector. Note: COA ROSA covers mostly senior officials, executives, and board members.',
      };
    }
    if (route.view === 'sources') {
      return {
        metaLeft: 'COA ROSA 2009–2024 · DATA SOURCES & DOWNLOADS',
        metaRight: `${sourcesData?.summary.totalPdfs ?? 16} PUBLISHED PDFS · ${sourcesData?.summary.totalPdfSizeLabel ?? '171.32 MB'} · CLOUDFLARE R2`,
        title: 'Documents, downloads and where the figures come from',
        lede: 'These are the 16 official Commission on Audit (COA) PDFs every figure was read from, the SHA-256 fingerprints that prove copy identity, and the open Parquet, CSV, and JSON files behind this portal.',
      };
    }
    if (route.view === 'methodology') {
      return {
        metaLeft: 'COA ROSA 2009–2024 · METHODOLOGY & AUDIT',
        metaRight: `${sourcesData?.summary.totalChecks ?? 103} AUTOMATED CROSS-CHECKS · ${sourcesData?.summary.checksWarn ?? 0} WARNINGS`,
        title: 'Methodology, extraction pipeline and cross-checks',
        lede: 'How tables were extracted from official COA PDFs (including Type3 font decoding for Year 2020–2021), how parts reconcile across all 16 years (2009–2024), and every known anomaly in the official COA source reports.',
      };
    }
    return {
      metaLeft: 'COMMISSION ON AUDIT · GLOBAL OVERVIEW · MOSTLY SENIOR OFFICIALS',
      metaRight: '16 ANNUAL REPORTS · YEARS 2009–2024',
      title: 'Report on Salaries and Allowances (2009–2024)',
      lede: 'Explore 16 years of audited compensation for principal officers, executives, and governing board members across National Government Agencies, GOCCs, Water Districts, and SUCs — note that COA ROSA reports mostly senior officials, not rank-and-file employees.',
    };
  }, [route.view, activeDepartment, activePerson, activeYear, departments.length, people, sourcesData]);

  // Keep <title>, <meta description>, and canonical link in sync for SEO & sharing
  useEffect(() => {
    const path = routeToPath(route);
    let title = 'BetterGov.ph · COA Report on Salaries and Allowances (2009–2024)';
    if (route.view === 'department' && activeDepartment) {
      title = `${activeDepartment.agency} — Salaries & Allowances (${activeDepartment.firstYear}–${activeDepartment.lastYear}) | BetterGov.ph`;
    } else if (route.view === 'person' && activePerson) {
      title = `${activePerson.name} — Government Official Compensation (${activePerson.firstYear}–${activePerson.lastYear}) | BetterGov.ph`;
    } else if (route.view === 'year') {
      title = `Year ${activeYear} Salaries & Allowances — COA ROSA | BetterGov.ph`;
    } else if (route.view === 'departments') {
      title = 'Departments & Agencies Directory — COA Salaries & Allowances | BetterGov.ph';
    } else if (route.view === 'officials') {
      title = 'Government Officials Directory (40,836 Officials) — COA ROSA | BetterGov.ph';
    } else if (route.view === 'sources') {
      title = 'Data Sources & R2 Downloads — COA ROSA | BetterGov.ph';
    } else if (route.view === 'methodology') {
      title = 'Methodology & Cross-Checks — COA ROSA | BetterGov.ph';
    }
    updateDocumentMeta({
      title,
      description: mastheadContent.lede,
      path,
    });
  }, [route, activeDepartment, activePerson, activeYear, mastheadContent.lede]);

  if (error) {
    return (
      <div className="loading-screen">
        <h2 style={{ margin: 0, color: '#b42525' }}>Failed to load COA ROSA dataset</h2>
        <p style={{ margin: 0, fontSize: 13 }}>{error}</p>
      </div>
    );
  }

  const isYearRoute = route.view === 'year';

  return (
    <div>
      {/* Official BetterGov.ph Flat Band-Navy Announcement Strip */}
      <div className="ed-beta-bar">
        <div className="ed-beta-inner">
          <div className="ed-beta-left">
            <span className="ed-beta-flag">OPEN DATA</span>
            <span className="ed-beta-full">
              BETTERGOV.PH · COA Report on Salaries and Allowances — Senior Officials &amp; Board Members (Years 2009–2024)
            </span>
            <span className="ed-beta-short">
              COA Salaries &amp; Allowances (2009–2024)
            </span>
          </div>
          <div className="ed-beta-right">
            <a className="ed-beta-link" href="/docs#api">
              API
            </a>
            <span className="ed-beta-sep" aria-hidden="true">·</span>
            <a className="ed-beta-link" href="/docs#mcp">
              MCP
            </a>
            <a
              className="ed-beta-cta"
              href="https://bettergov.ph"
              target="_blank"
              rel="noreferrer"
            >
              BetterGov.ph →
            </a>
          </div>
        </div>
      </div>

      {/* Sticky Paper-White Header with Official Horizontal Logo & Year Switcher */}
      <header className="app-header">
        <div className="header-inner">
          <div className="header-top">
            <a
              href="/"
              className="brand-block"
              style={{ textDecoration: 'none' }}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                openNavTab('overview');
              }}
            >
              <img
                src="/logos/bettergov-primary.png"
                alt="BetterGov.PH"
                className="brand-logo"
              />
              <div className="brand-divider" />
              <div className="brand-tagline">
                COA REPORT ON SALARIES AND ALLOWANCES
                <br />
                SENIOR OFFICIALS &amp; BOARD COMPENSATION · 2009–2024
              </div>
            </a>

            <div className="header-controls">
              <div className="year-selector">
                <Calendar size={15} className="year-selector-icon" />
                <span className="year-selector-label">Jump to Year</span>
                <select
                  aria-label="Jump to Global Overview or Year"
                  value={isYearRoute ? String(activeYear) : 'OVERVIEW'}
                  onChange={(e) => {
                    if (e.target.value === 'OVERVIEW') {
                      openNavTab('overview');
                    } else {
                      openYearView(Number(e.target.value), 'summary');
                    }
                  }}
                >
                  <option value="OVERVIEW">All Years</option>
                  {yearsDesc.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                className="mobile-menu-btn"
                aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen((v) => !v)}
              >
                {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
                <span>{mobileMenuOpen ? 'Close' : 'Menu'}</span>
              </button>
            </div>
          </div>

          <div ref={aboutMenuRef} className="nav-bar-wrap">
            <nav ref={navTabsRef} className="nav-tabs" aria-label="Report views">
              {PRIMARY_TABS.map((t) => {
                const Icon = t.icon;
                const href = t.id === 'year' ? `/year/${activeYear}` : t.path;
                return (
                  <a
                    key={t.id}
                    href={href}
                    className={`nav-tab ${activeNavTab === t.id ? 'active' : ''}`}
                    style={{ textDecoration: 'none' }}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      openNavTab(t.id);
                    }}
                  >
                    <Icon size={15} />
                    {t.label}
                    {t.id === 'year' && (
                      <span className="nav-tab-badge">Year {activeYear}</span>
                    )}
                  </a>
                );
              })}

              <div
                className="nav-dropdown"
                onMouseEnter={handleAboutEnter}
                onMouseLeave={handleAboutLeave}
              >
                <button
                  type="button"
                  className={`nav-tab ${isAboutActive || aboutOpen ? 'active' : ''}`}
                  aria-haspopup="menu"
                  aria-expanded={aboutOpen}
                  onClick={() => setAboutOpen((v) => !v)}
                >
                  <Info size={15} />
                  About
                  <ChevronDown
                    size={13}
                    style={{
                      opacity: 0.75,
                      transition: 'transform 0.15s',
                      transform: aboutOpen ? 'rotate(180deg)' : 'none',
                    }}
                  />
                </button>
              </div>
            </nav>

            {aboutOpen && (
              <div
                className="nav-dropdown-menu"
                role="menu"
                onMouseEnter={handleAboutEnter}
                onMouseLeave={handleAboutLeave}
              >
                <a
                  href="/sources"
                  role="menuitem"
                  className={`nav-dropdown-item ${activeNavTab === 'sources' ? 'active' : ''}`}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    openNavTab('sources');
                  }}
                >
                  <FileText size={15} className="nav-dropdown-icon" />
                  <div>
                    <div className="nav-dropdown-title">Data Sources</div>
                    <div className="nav-dropdown-desc">16 COA PDFs, SHA-256 checksums &amp; R2 downloads</div>
                  </div>
                </a>
                <a
                  href="/methodology"
                  role="menuitem"
                  className={`nav-dropdown-item ${activeNavTab === 'methodology' ? 'active' : ''}`}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    openNavTab('methodology');
                  }}
                >
                  <BookOpen size={15} className="nav-dropdown-icon" />
                  <div>
                    <div className="nav-dropdown-title">Methodology</div>
                    <div className="nav-dropdown-desc">Extraction pipeline, schema &amp; cross-checks</div>
                  </div>
                </a>
                <a
                  href="/docs"
                  role="menuitem"
                  className="nav-dropdown-item"
                  onClick={() => setAboutOpen(false)}
                >
                  <Code2 size={15} className="nav-dropdown-icon" />
                  <div>
                    <div className="nav-dropdown-title">API &amp; MCP</div>
                    <div className="nav-dropdown-desc">Public REST API (/api/v1) &amp; MCP server (/mcp)</div>
                  </div>
                </a>
                <a
                  href="https://bettergov.ph/about"
                  target="_blank"
                  rel="noreferrer"
                  role="menuitem"
                  className="nav-dropdown-item"
                  onClick={() => setAboutOpen(false)}
                >
                  <ExternalLink size={15} className="nav-dropdown-icon" />
                  <div>
                    <div className="nav-dropdown-title">About BetterGov.ph</div>
                    <div className="nav-dropdown-desc">Open civic-tech &amp; public data initiative</div>
                  </div>
                </a>
              </div>
            )}
          </div>

          {mobileMenuOpen && (
            <nav className="mobile-drawer" aria-label="Mobile navigation">
              <div className="mobile-drawer-grid">
                {PRIMARY_TABS.map((t) => {
                  const Icon = t.icon;
                  const href = t.id === 'year' ? `/year/${activeYear}` : t.path;
                  return (
                    <a
                      key={t.id}
                      href={href}
                      className={`mobile-drawer-link ${activeNavTab === t.id ? 'active' : ''}`}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                        e.preventDefault();
                        openNavTab(t.id);
                      }}
                    >
                      <Icon size={16} />
                      <span>{t.label}</span>
                      {t.id === 'year' && (
                        <span className="nav-tab-badge" style={{ marginLeft: 'auto' }}>
                          Year {activeYear}
                        </span>
                      )}
                    </a>
                  );
                })}
              </div>
              <div className="mobile-drawer-section">
                <div className="mobile-drawer-heading">ABOUT</div>
                <div className="mobile-drawer-grid">
                  <a
                    href="/sources"
                    className={`mobile-drawer-link ${activeNavTab === 'sources' ? 'active' : ''}`}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      openNavTab('sources');
                    }}
                  >
                    <FileText size={16} />
                    <span>Data Sources</span>
                  </a>
                  <a
                    href="/methodology"
                    className={`mobile-drawer-link ${activeNavTab === 'methodology' ? 'active' : ''}`}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      openNavTab('methodology');
                    }}
                  >
                    <BookOpen size={16} />
                    <span>Methodology</span>
                  </a>
                  <a
                    href="/docs"
                    className="mobile-drawer-link"
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    <Code2 size={16} />
                    <span>API &amp; MCP</span>
                  </a>
                  <a
                    href="https://bettergov.ph/about"
                    target="_blank"
                    rel="noreferrer"
                    className="mobile-drawer-link"
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    <ExternalLink size={16} />
                    <span>About BetterGov.ph</span>
                  </a>
                </div>
              </div>
            </nav>
          )}
        </div>
      </header>

      {/* Flat Band-Navy Editorial Masthead */}
      <section className="ed-masthead">
        <div className="ed-masthead-inner">
          <div className="ed-masthead-meta">
            <span>{mastheadContent.metaLeft}</span>
            <span>{mastheadContent.metaRight}</span>
          </div>
          <h1 className="ed-masthead-title">{mastheadContent.title}</h1>
          <p className="ed-masthead-lede">{mastheadContent.lede}</p>
        </div>
      </section>

      <main className="app-main">
        {loadingBase || !overview ? (
          <div className="loading-screen">
            <div className="spinner" />
            <span>Loading 16-year COA ROSA analytics...</span>
          </div>
        ) : (
          <>
            {route.view === 'overview' && (
              <OverviewTab
                overview={overview}
                departments={departments}
                onOpenYear={(yr) => openYearView(yr, 'summary')}
                onSelectDepartment={openDepartment}
                onOpenPersonByName={openPersonByName}
                onJumpTab={(t) => openNavTab(t as NavTabId)}
              />
            )}

            {route.view === 'year' && (
              <YearView
                year={activeYear}
                initialSubTab={yearSubTab}
                sourcePdfUrl={activeYearPdfUrl}
                overview={overview}
                departments={departments}
                yearData={yearData}
                loadingYear={loadingYear}
                onSelectYear={(yr) => navigate({ view: 'year', year: yr })}
                onBackToOverview={() => openNavTab('overview')}
                onOpenSources={() => openNavTab('sources')}
                onSelectDepartment={openDepartment}
                onSelectOfficial={handleSelectOfficialRecord}
              />
            )}

            {route.view === 'departments' && (
              <DepartmentsTab
                departments={departments}
                selectedYear="ALL"
                onSelectYear={(yr) => {
                  if (typeof yr === 'number') openYearView(yr, 'agencies');
                }}
                onSelectDepartment={openDepartment}
              />
            )}

            {route.view === 'department' &&
              (activeDepartment ? (
                <DepartmentPage
                  department={activeDepartment}
                  allDepartments={departments}
                  yearData={yearData}
                  rosterYear={activeYear}
                  loadingYear={loadingYear}
                  onSelectRosterYear={setActiveYear}
                  onBackToDepartments={() => openNavTab('departments')}
                  onOpenDepartment={openDepartment}
                  onOpenPersonByName={openPersonByName}
                />
              ) : (
                <div className="card">
                  <div className="card-body">
                    <h2 className="card-title">Agency not found</h2>
                    <p style={{ color: '#2b3a55' }}>
                      We could not find an agency matching this URL in the COA ROSA 2009–2024 dataset.
                    </p>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => openNavTab('departments')}
                    >
                      Browse All Departments &amp; Agencies
                    </button>
                  </div>
                </div>
              ))}

            {route.view === 'officials' && (
              <OfficialsTab
                overview={overview}
                people={people}
                loadingPeople={loadingPeople}
                onOpenPerson={openPerson}
                onOpenPersonByName={openPersonByName}
              />
            )}

            {route.view === 'person' &&
              (loadingPeople || !people ? (
                <div className="loading-screen">
                  <div className="spinner" />
                  <span>Loading official compensation profile...</span>
                </div>
              ) : activePerson ? (
                <OfficialPage
                  person={activePerson}
                  departments={departments}
                  yearData={yearData}
                  inspectYear={activeYear}
                  loadingYear={loadingYear}
                  onSelectInspectYear={setActiveYear}
                  onBackToPeople={() => openNavTab('officials')}
                  onOpenDepartment={openDepartment}
                />
              ) : (
                <div className="card">
                  <div className="card-body">
                    <h2 className="card-title">Official profile not found</h2>
                    <p style={{ color: '#2b3a55' }}>
                      We could not find an official matching this URL in the COA ROSA directory.
                    </p>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => openNavTab('officials')}
                    >
                      Search All Government Officials
                    </button>
                  </div>
                </div>
              ))}

            {route.view === 'sectors' && (
              <SectorsTiersTab overview={overview} selectedYear="ALL" />
            )}

            {route.view === 'components' && (
              <ComponentsIndirectTab overview={overview} selectedYear="ALL" />
            )}

            {route.view === 'regions' && <RegionsTab overview={overview} selectedYear="ALL" />}

            {route.view === 'sources' && sourcesData && (
              <SourcesTab
                data={sourcesData}
                onOpenYear={(yr) => openYearView(yr, 'summary')}
                onOpenMethodology={() => openNavTab('methodology')}
              />
            )}

            {route.view === 'methodology' && sourcesData && (
              <MethodologyTab
                data={sourcesData}
                onOpenSources={() => openNavTab('sources')}
                onOpenOverview={() => openNavTab('overview')}
                onOpenYear={(yr) => openYearView(yr, 'summary')}
              />
            )}
          </>
        )}
      </main>

      {/* Official BetterGov.ph Darkest-Navy Footer (#08286E) */}
      <footer className="ed-footer">
        <div className="ed-footer-inner">
          <div className="ed-footer-top">
            <div>
              <img
                src="/logos/bettergov-inverse.png"
                alt="BetterGov.PH"
                className="ed-footer-logo"
              />
              <p className="ed-footer-desc">
                Open-source civic data explorer for the Commission on Audit (COA) Annual Report on Salaries and Allowances (covering mostly senior officials and governing board members), by BetterGov.ph.
              </p>
              <div className="ed-footer-flags">
                <span className="ed-footer-flag">OPEN SOURCE</span>
                <span className="ed-footer-flag">COA ROSA 2009–2024</span>
                <span className="ed-footer-flag">AUDITED CROSS-CHECKS</span>
              </div>
            </div>

            <div>
              <h3 className="ed-footer-col-title">EXPLORE</h3>
              <ul className="ed-footer-links">
                <li>
                  <a
                    href="/"
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      openNavTab('overview');
                    }}
                  >
                    Global Overview (2009–2024)
                  </a>
                </li>
                <li>
                  <a
                    href={`/year/${activeYear}`}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      openYearView(activeYear, 'summary');
                    }}
                  >
                    By Year (Year {activeYear})
                  </a>
                </li>
                <li>
                  <a
                    href="/agencies"
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      openNavTab('departments');
                    }}
                  >
                    Directory (Departments &amp; Agencies)
                  </a>
                </li>
                <li>
                  <a
                    href="/people"
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      openNavTab('officials');
                    }}
                  >
                    People Directory (All Officials)
                  </a>
                </li>
                <li>
                  <a
                    href="/sources"
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      openNavTab('sources');
                    }}
                  >
                    Data Sources &amp; PDF Downloads
                  </a>
                </li>
                <li>
                  <a
                    href="/methodology"
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      openNavTab('methodology');
                    }}
                  >
                    Methodology &amp; Cross-Checks
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="ed-footer-col-title">RESOURCES</h3>
              <ul className="ed-footer-links">
                <li>
                  <a href="/docs">
                    API &amp; MCP Documentation
                  </a>
                </li>
                <li>
                  <a href="/api/v1/openapi.json">
                    OpenAPI 3.1 Specification
                  </a>
                </li>
                <li>
                  <a href="https://bettergov.ph" target="_blank" rel="noreferrer">
                    BetterGov.ph Portal
                  </a>
                </li>
                <li>
                  <a href="https://www.coa.gov.ph/reports/report-on-salaries-and-allowances/" target="_blank" rel="noreferrer">
                    Commission on Audit (COA) ROSA
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="ed-footer-bottom">
            <span>SOURCE: COMMISSION ON AUDIT (COA) ANNUAL ROSA REPORTS · YEARS 2009–2024</span>
            <span>BETTERGOV.PH · MIT</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
