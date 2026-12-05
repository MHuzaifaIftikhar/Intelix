import { useEffect, useRef, useState } from 'react';
import { AnalyticsGraphs } from './components/AnalyticsGraphs';
import { QuickLaunchAgents, RecentActivity } from './components/AgentsActivity';
import { EventPanel } from './components/EventPanel';
import { Hero } from './components/Hero';
import { LeadsTable } from './components/LeadsTable';
import type { FilterKey } from './components/LeadsTable';
import { LiveUnmasker } from './components/LiveUnmasker';
import { PitchDrawer } from './components/PitchDrawer';
import { SenderPoolView } from './components/SenderPoolView';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar, TopBar } from './components/Shell';
import type { TabKey } from './components/Shell';
import { StatCards } from './components/StatCards';
import { Toasts } from './components/ui';
import { useStore } from './store';

export default function App() {
  const { health } = useStore();
  const [tab, setTab] = useState<TabKey>('command');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [search, setSearch] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(() => window.innerWidth >= 1280);
  const [pendingScroll, setPendingScroll] = useState<string | null>(null);
  const mainRef = useRef<HTMLElement>(null);

  const goLeads = (f: string) => {
    setFilter(f as FilterKey);
    setTab('leads');
  };

  const changeTab = (t: TabKey) => {
    setTab(t);
    mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    if (!pendingScroll || tab !== 'command') return;
    const t = window.setTimeout(() => {
      document.getElementById(pendingScroll)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setPendingScroll(null);
    }, 60);
    return () => window.clearTimeout(t);
  }, [pendingScroll, tab]);

  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      <Sidebar
        tab={tab}
        onTab={changeTab}
        onSettings={() => setSettingsOpen(true)}
        onScrollTo={setPendingScroll}
        panelOpen={panelOpen}
        onTogglePanel={() => setPanelOpen((o) => !o)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          search={search}
          onSearch={setSearch}
          onSubmitSearch={() => goLeads('all')}
          onHistory={() => changeTab('senders')}
          onTogglePanel={() => setPanelOpen((o) => !o)}
          panelOpen={panelOpen}
        />
        {health?.status === 'locked' && (
          <div className="bg-rose-600 px-4 py-1.5 text-center text-xs font-semibold text-white">
            Runtime security lock engaged ({health.lock_code}). All gateway endpoints return HTTP 423.
          </div>
        )}

        <div className="flex min-h-0 flex-1">
          <main ref={mainRef} className="min-w-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 lg:px-6">
            {tab === 'command' && (
              <>
                <Hero />
                <StatCards onNavigate={goLeads} />
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                  <QuickLaunchAgents onConfigure={() => setSettingsOpen(true)} />
                  <RecentActivity />
                </div>
                <div id="unmasker" className="scroll-mt-4"><LiveUnmasker /></div>
                <div id="analytics" className="scroll-mt-4"><AnalyticsGraphs /></div>
              </>
            )}
            {tab === 'leads' && (
              <>
                <StatCards onNavigate={goLeads} />
                <LeadsTable filter={filter} onFilter={setFilter} search={search} onSearch={setSearch} />
              </>
            )}
            {tab === 'senders' && <SenderPoolView />}
          </main>

          {panelOpen && <EventPanel onClose={() => setPanelOpen(false)} />}
        </div>
      </div>

      <PitchDrawer />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <Toasts />
    </div>
  );
}
