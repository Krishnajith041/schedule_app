import { useState, useMemo } from 'react';
import { CalendarX, Trash2, Repeat, AlertTriangle } from 'lucide-react';
import { useAppContext } from '../state/AppContext';
import { useAuth } from '../state/AuthContext';
import { GlassCard } from '../components/GlassCard';
import { EventCard } from '../components/EventCard';
import { formatINR } from '../lib/currency';
import { calcLineCost } from '../lib/cost';
import { formatDisplayDate } from '../lib/dates';
import { getFutureOccurrences } from '../lib/recurrence';
import {
  deleteEventFromCloud,
} from '../lib/cloudSync';
import type { CateringEvent } from '../types';

export function UpcomingEventsPage() {
  const { state, dispatch, cloudConfig, syncNow } = useAppContext();
  const { user } = useAuth();

  const isAdmin = user?.role === 'admin';

  // Which event is pending delete confirmation
  const [deleteConfirm, setDeleteConfirm] = useState<CateringEvent | null>(null);

  // Expand all events (including recurrences) into a flat list of { date, event }
  const allOccurrences = useMemo(() => {
    const list: { date: string; event: CateringEvent }[] = [];
    for (const ev of state.events) {
      const occs = getFutureOccurrences(ev);
      list.push(...occs);
    }
    // Sort by date asc
    list.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    return list;
  }, [state.events]);

  // Group by date
  const grouped = useMemo(() => {
    const map = new Map<string, { date: string; event: CateringEvent }[]>();
    for (const occ of allOccurrences) {
      if (!map.has(occ.date)) map.set(occ.date, []);
      map.get(occ.date)!.push(occ);
    }
    return Array.from(map.entries());
  }, [allOccurrences]);

  // Compute total cost for a set of events on a date
  const foodMap = useMemo(
    () => new Map(state.foodItems.map(fi => [fi.id, fi])),
    [state.foodItems]
  );

  function dayTotal(events: { event: CateringEvent }[]): number {
    return events.reduce((sum, { event }) =>
      sum + event.items.reduce((s, ei) => {
        const fi = foodMap.get(ei.foodItemId);
        if (!fi) return s;
        return s + calcLineCost(fi.pricePerUnit, fi.defaultQuantity, ei.quantity);
      }, 0)
    , 0);
  }

  async function handleDeleteEvent(scope: 'this' | 'all') {
    if (!deleteConfirm) return;
    const idToDelete = deleteConfirm.id;
    if (scope === 'all' || !deleteConfirm.recurrence) {
      dispatch({ type: 'DELETE_EVENT_SERIES', payload: { id: idToDelete } });
    } else {
      dispatch({ type: 'DELETE_EVENT', payload: { id: idToDelete } });
    }
    setDeleteConfirm(null);
    await deleteEventFromCloud(idToDelete, cloudConfig, user?.username);
    syncNow();
  }

  return (
    <div className="page-content px-4 pt-6 pb-24">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Upcoming</h1>
          <p className="text-sm text-white/50 mt-0.5">
            {allOccurrences.length} event{allOccurrences.length !== 1 ? 's' : ''} ahead
          </p>
        </div>
      </div>

      {grouped.length === 0 ? (
        <GlassCard className="p-10 text-center animate-fade-in-up">
          <CalendarX size={36} className="text-white/20 mx-auto mb-3" />
          <p className="text-white/40 text-sm">No upcoming events</p>
          <p className="text-white/25 text-xs mt-1">Add events on the Schedule tab</p>
        </GlassCard>
      ) : (
        <div className="flex flex-col gap-6">
          {grouped.map(([date, occs]) => {
            const total = dayTotal(occs);
            return (
              <div key={date} className="animate-fade-in-up">
                {/* Date header */}
                <div className="flex items-center justify-between mb-2 px-1">
                  <h2 className="font-display font-bold text-white/80 text-sm">
                    {formatDisplayDate(date)}
                  </h2>
                  {total > 0 && (
                    <span className="text-xs font-semibold text-violet-300">
                      {formatINR(total)}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-3">
                  {occs.map(({ event }, i) => (
                    <EventCard
                      key={`${event.id}-${date}-${i}`}
                      event={event}
                      occurrenceDate={date}
                      foodItems={state.foodItems}
                      onEdit={() => {}}
                      onDelete={() => setDeleteConfirm(event)}
                      readOnly={!isAdmin}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Delete Confirmation Modal ── */}
      {deleteConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="del-upcoming-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in"
        >
          <div className="glass-card max-w-sm w-full p-6 border border-white/20 shadow-2xl animate-fade-in-up text-center">
            {/* Warning icon */}
            <div className="w-14 h-14 rounded-2xl bg-red-500/15 border border-red-500/30 mx-auto mb-4 flex items-center justify-center shadow-lg shadow-red-500/20">
              <Trash2 size={28} className="text-red-400" />
            </div>

            <h3 id="del-upcoming-title" className="text-lg font-bold text-white font-display">
              Delete Event
            </h3>
            <p className="text-sm text-white/70 mt-2 mb-5 leading-relaxed">
              Are you sure you want to delete{' '}
              <strong className="text-white">{deleteConfirm.title}</strong>?
            </p>

            {deleteConfirm.recurrence ? (
              /* Recurring event — ask scope */
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-1.5 justify-center text-pink-400 text-xs mb-1">
                  <Repeat size={12} />
                  <span>This is a recurring event</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteEvent('this')}
                  className="w-full py-2.5 px-4 rounded-xl bg-orange-500/20 hover:bg-orange-500/30 text-sm font-semibold text-orange-300 border border-orange-500/30 cursor-pointer transition-all"
                >
                  Delete This Occurrence Only
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteEvent('all')}
                  className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-sm font-semibold text-white border border-red-400/30 cursor-pointer transition-all flex items-center justify-center gap-1.5"
                >
                  <AlertTriangle size={14} />
                  Delete Entire Series
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteConfirm(null)}
                  className="w-full py-2 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-semibold text-white/70 border border-white/15 cursor-pointer transition-all"
                >
                  Cancel
                </button>
              </div>
            ) : (
              /* Single event */
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setDeleteConfirm(null)}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/20 text-sm font-semibold text-white border border-white/15 cursor-pointer transition-all"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteEvent('all')}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-sm font-semibold text-white border border-red-400/30 cursor-pointer transition-all flex items-center justify-center gap-1.5"
                >
                  <Trash2 size={14} />
                  Delete
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
