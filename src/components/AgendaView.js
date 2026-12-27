'use client'

import { useMemo } from 'react'
import { CalendarDays, CheckSquare, BookOpen, Clock, MapPin, ListChecks, AlertTriangle } from 'lucide-react'
import { todayStr } from '@/lib/localDate'
import { describeLocation } from '@/lib/maps'
import { visibleItems } from '@/lib/customLists'
import { eventDaysWithin, isMultiDay, spanLabel } from '@/lib/eventSpan'
import { toYMDLocal } from '@/lib/calendarView'
import { priorityMeta } from '@/lib/priority'

const DAYS_AHEAD = 14

// Overdue work is grouped under its own pinned heading rather than left in the
// past days it belongs to — the agenda starts at Today, so those days would sit
// above the fold in reverse-urgency order, which is exactly backwards.
const OVERDUE_KEY = '__overdue__'

/**
 * The location line on an agenda row, as a map link when it is somewhere you can
 * actually walk to.
 *
 * `stopPropagation` matters: the whole row is a click target that opens the item, and
 * without it tapping the address would open the detail view *and* navigate away.
 */
function AgendaLocation({ location }) {
  const desc = describeLocation(location)
  if (desc.kind === 'empty') return null

  const style = { display: 'flex', alignItems: 'center', gap: 3, fontSize: '0.72rem', color: 'var(--text-3)' }

  if (desc.kind !== 'place') {
    return <span style={style}><MapPin size={9} />{desc.text}</span>
  }

  return (
    <a href={desc.url} target="_blank" rel="noopener noreferrer"
       onClick={e => e.stopPropagation()}
       title="Open in Google Maps"
       style={{ ...style, color: 'var(--blue)', textDecoration: 'none' }}>
      <MapPin size={9} />
      <span style={{ textDecoration: 'underline', textDecorationStyle: 'dotted', textUnderlineOffset: 2 }}>{desc.text}</span>
    </a>
  )
}

/** '3 days ago' / 'Yesterday' — how late something is, in words. */
function overdueLabel(dateStr) {
  const due = new Date(dateStr + 'T00:00:00')
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const days = Math.round((today - due) / 86400000)
  if (days <= 0) return ''
  if (days === 1) return 'Yesterday'
  if (days < 7)  return `${days} days ago`
  if (days < 14) return 'Last week'
  return due.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/**
 * Returns a human-friendly day header: "Today", "Tomorrow", or "Monday Jun 16".
 */
function dayLabel(dateStr) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const tomorrow = new Date(today)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const d = new Date(dateStr + 'T00:00:00')
  if (d.getTime() === today.getTime()) return 'Today'
  if (d.getTime() === tomorrow.getTime()) return 'Tomorrow'
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
}

/**
 * Format a timed ISO string to "9:00 AM" or "9:00 AM – 10:30 AM".
 */
function formatTimeRange(start, end) {
  const opts = { hour: 'numeric', minute: '2-digit', hour12: true }
  const s = new Date(start).toLocaleTimeString('en-US', opts)
  if (!end) return s
  const e = new Date(end).toLocaleTimeString('en-US', opts)
  return `${s} – ${e}`
}

/**
 * AgendaView — condensed 14-day chronological list of everything.
 *
 * Props:
 *   events            — user calendar events (already expanded / visible)
 *   todos             — all user todos
 *   canvasAssignments — Canvas assignments array
 *   canvasClassEvents — expanded recurring class schedule instances
 *   todoCategories    — [{id, label, color}]
 *   eventCategories   — [{id, label, color}]
 *   customLists       — custom list array (for due-date entries)
 *   onEventClick(event)             — opens EventModal
 *   onTodoClick(todo)               — opens AddTodoModal
 *   onCanvasClick(assignment)       — opens canvas detail modal
 *   onCustomListClick(listId)       — navigates to that custom list
 *   isMobile
 */
export default function AgendaView({
  events = [],
  todos = [],
  canvasAssignments = [],
  canvasClassEvents = [],
  todoCategories = [],
  eventCategories = [],
  customLists = [],
  onEventClick,
  onTodoClick,
  onCanvasClick,
  onCustomListClick,
  isMobile = false,
}) {
  // Build a flat list of agenda items with a normalized dateStr for grouping
  const items = useMemo(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const endDate = new Date(today)
    endDate.setDate(endDate.getDate() + DAYS_AHEAD)
    endDate.setHours(23, 59, 59, 999)

    const result = []

    /* ── User events ──
       One row per day the event covers, not one row for its start.

       This used to file an event under `start.slice(0, 10)` and skip anything whose
       start was before today, which broke multi-day events twice over: a conference
       running Monday to Wednesday appeared only on Monday, and once Monday had passed
       it vanished from the agenda entirely — the event was *in progress* and the
       agenda had stopped mentioning it. `eventDaysWithin` asks the question the
       agenda actually has: which of the days I am showing does this cover? */
    const windowFrom = toYMDLocal(today)
    const windowTo   = toYMDLocal(endDate)

    for (const ev of events) {
      if (!ev.start) continue
      const catColor = eventCategories.find(c => c.id === ev.extendedProps?.category)?.color || ev.color || 'var(--blue)'
      const span = isMultiDay(ev)

      for (const dateStr of eventDaysWithin(ev, windowFrom, windowTo)) {
        result.push({
          type: 'event',
          // A row per day needs a key per day; the bare event id would collide.
          id: span ? `${ev.id}-${dateStr}` : ev.id,
          dateStr,
          /* Sort within the day by the event's own start on its first day, and to the
             top of the day on every day after — a multi-day event is context for the
             day rather than something happening at 9am on it. */
          sortKey: dateStr === toYMDLocal(new Date(ev.start)) ? ev.start : `${dateStr}T00:00:00`,
          allDay: !!ev.allDay,
          title: ev.title || 'Untitled event',
          subtitle: ev.allDay
            ? (spanLabel(ev, dateStr) ?? ev.extendedProps?.notes ?? null)
            : formatTimeRange(ev.start, ev.end),
          span: spanLabel(ev, dateStr),
          color: ev.color || catColor,
          // Events carry a real location field now; this used to borrow `notes`, which
          // meant every note body was labelled with a map pin.
          location: ev.extendedProps?.location || null,
          raw: ev,
        })
      }
    }

    // ── Class schedule instances ─────────────────────────────────────────────
    for (const ev of canvasClassEvents) {
      if (!ev.start) continue
      const start = new Date(ev.start)
      if (start < today || start > endDate) continue
      const dateStr = ev.start.slice(0, 10)
      result.push({
        type: 'class',
        id: ev.id,
        dateStr,
        sortKey: ev.start,
        allDay: false,
        title: ev.title || 'Class',
        subtitle: formatTimeRange(ev.start, ev.end),
        color: ev.color || '#3a6fa8',
        location: ev.extendedProps?.location || null,
        professor: ev.extendedProps?.professor || null,
        raw: ev,
      })
    }

    // ── Todos with due dates ─────────────────────────────────────────────────
    for (const todo of todos) {
      if (todo.completed || !todo.dueDate) continue
      const due = new Date(todo.dueDate + 'T00:00:00')
      if (due > endDate) continue
      const overdue = due < today
      const catColor = todoCategories.find(c => c.id === todo.category)?.color || '#94a3b8'
      result.push({
        type: 'todo',
        id: todo.id,
        overdue,
        dueDateStr: todo.dueDate,
        dateStr: overdue ? OVERDUE_KEY : todo.dueDate,
        sortKey: todo.dueDate + 'T23:59:00', // todos sort last within their day
        allDay: true,
        title: todo.title || 'Untitled task',
        subtitle: todoCategories.find(c => c.id === todo.category)?.label || null,
        color: catColor,
        priority: todo.priority,
        raw: todo,
      })
    }

    // ── Canvas assignments ───────────────────────────────────────────────────
    for (const a of canvasAssignments) {
      if (a.done || a.hidden || !a.dueAt) continue
      const due = new Date(a.dueAt)
      if (due > endDate) continue
      const overdue = due < today
      const dateStr = a.dueAt.slice(0, 10)
      result.push({
        type: 'canvas',
        id: a.id,
        overdue,
        dueDateStr: dateStr,
        dateStr: overdue ? OVERDUE_KEY : dateStr,
        sortKey: a.dueAt,
        allDay: false,
        title: a.title || 'Assignment',
        subtitle: a.courseName || 'Canvas',
        color: '#E8751A',
        raw: a,
      })
    }

    // ── Custom list due dates ────────────────────────────────────────────────
    for (const list of customLists) {
      const accent       = list.color || '#3a6fa8'
      const items        = visibleItems(list) // tombstoned items are off the list
      const totalCount   = items.length
      const checkedCount = items.filter(i => i.checked).length
      const isComplete   = totalCount > 0 && checkedCount === totalCount

      // List-level due date (only when not fully complete)
      if (list.dueDate && !isComplete) {
        const due = new Date(list.dueDate + 'T00:00:00')
        if (due <= endDate) {
          const overdue = due < today
          result.push({
            type: 'custom-list',
            id: `list-${list.id}`,
            listId: list.id,
            overdue,
            dueDateStr: list.dueDate,
            dateStr: overdue ? OVERDUE_KEY : list.dueDate,
            sortKey: list.dueDate + 'T23:59:00',
            allDay: true,
            title: list.name,
            subtitle: `${checkedCount}/${totalCount} items`,
            color: accent,
            raw: list,
          })
        }
      }

      // Item-level due dates (unchecked items only)
      for (const item of items) {
        if (item.checked || !item.dueDate) continue
        const due = new Date(item.dueDate + 'T00:00:00')
        if (due > endDate) continue
        const overdue = due < today
        result.push({
          type: 'custom-list-item',
          id: `listitem-${list.id}-${item.id}`,
          listId: list.id,
          overdue,
          dueDateStr: item.dueDate,
          dateStr: overdue ? OVERDUE_KEY : item.dueDate,
          sortKey: item.dueDate + 'T23:59:00',
          allDay: true,
          title: item.text,
          subtitle: list.name,
          color: accent,
          raw: item,
        })
      }
    }

    // Sort: overdue first, then by date+time, then allDay items at end of each day
    result.sort((a, b) => {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1
      // Within overdue, oldest first — the most late is the most urgent.
      if (a.overdue && b.overdue) return (a.dueDateStr ?? '').localeCompare(b.dueDateStr ?? '')
      if (a.dateStr !== b.dateStr) return a.dateStr.localeCompare(b.dateStr)
      // allDay items after timed items
      if (a.allDay !== b.allDay) return a.allDay ? 1 : -1
      return a.sortKey.localeCompare(b.sortKey)
    })

    return result
  }, [events, todos, canvasAssignments, canvasClassEvents, todoCategories, eventCategories, customLists])

  // Group by dateStr
  const grouped = useMemo(() => {
    const map = new Map()
    for (const item of items) {
      if (!map.has(item.dateStr)) map.set(item.dateStr, [])
      map.get(item.dateStr).push(item)
    }
    return Array.from(map.entries()) // [[dateStr, items[]], ...]
  }, [items])

  function handleItemClick(item) {
    if (item.type === 'event') onEventClick?.(item.raw)
    else if (item.type === 'todo') onTodoClick?.(item.raw)
    else if (item.type === 'canvas') onCanvasClick?.(item.raw)
    else if (item.type === 'custom-list' || item.type === 'custom-list-item') onCustomListClick?.(item.listId)
    // class events are read-only (match existing behavior)
  }


  if (grouped.length === 0) {
    return (
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, color: 'var(--text-3)', padding: 40 }}>
        <CalendarDays size={40} style={{ opacity: 0.3 }} />
        <div style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--text-2)' }}>Nothing overdue or in the next 14 days</div>
        <div style={{ fontSize: '0.78rem', textAlign: 'center', maxWidth: 260 }}>
          Add events, tasks with due dates, or connect Canvas to see upcoming items here.
        </div>
      </div>
    )
  }

  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: isMobile ? '12px 16px var(--scroll-end, 24px)' : '16px 20px var(--scroll-end, 32px)', display: 'flex', flexDirection: 'column', gap: 0 }}>
      {grouped.map(([dateStr, dayItems]) => {
        const isOverdue = dateStr === OVERDUE_KEY
        return (
        <div key={dateStr} style={{ marginBottom: 20 }}>
          {/* Day header */}
          <div style={{
            position: 'sticky',
            top: 0,
            zIndex: 10,
            padding: '6px 0 8px',
            background: 'var(--bg)',
            display: 'flex',
            alignItems: 'baseline',
            gap: 8,
          }}>
            <span style={{
              fontSize: '0.82rem',
              fontWeight: 800,
              // Compared against a *local* today. This was toISOString(), which
              // is UTC, so from ~8pm Eastern the highlight jumped to tomorrow.
              color: isOverdue ? '#ef4444' : dateStr === todayStr() ? 'var(--blue-text)' : 'var(--text)',
              letterSpacing: '0.01em',
              display: 'flex', alignItems: 'center', gap: 5,
            }}>
              {isOverdue && <AlertTriangle size={13} />}
              {isOverdue ? 'Overdue' : dayLabel(dateStr)}
            </span>
            <span style={{ fontSize: '0.66rem', fontWeight: 600, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.07em' }}>
              {dayItems.length} item{dayItems.length !== 1 ? 's' : ''}
            </span>
            <div style={{ flex: 1, height: 1, background: isOverdue ? 'rgba(239,68,68,.3)' : 'var(--border)', marginLeft: 4 }} />
          </div>

          {/* Items */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {dayItems.map(item => (
              <button
                key={`${item.type}-${item.id}`}
                onClick={() => handleItemClick(item)}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 12,
                  padding: '10px 14px',
                  borderRadius: 12,
                  border: '1px solid var(--border)',
                  background: 'var(--surface)',
                  cursor: (item.type === 'class') ? 'default' : 'pointer',
                  textAlign: 'left',
                  fontFamily: 'inherit',
                  width: '100%',
                  transition: 'background 0.12s, border-color 0.12s',
                  position: 'relative',
                  overflow: 'hidden',
                }}
                onMouseEnter={e => {
                  if (item.type !== 'class') {
                    e.currentTarget.style.background = 'var(--surface2)'
                    e.currentTarget.style.borderColor = item.color + '88'
                  }
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.background = 'var(--surface)'
                  e.currentTarget.style.borderColor = 'var(--border)'
                }}
              >
                {/* Color stripe */}
                <div style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  bottom: 0,
                  width: 3,
                  background: item.color,
                  borderRadius: '12px 0 0 12px',
                }} />

                {/* Icon */}
                <div style={{
                  flexShrink: 0,
                  marginTop: 1,
                  width: 26,
                  height: 26,
                  borderRadius: 8,
                  background: item.color + '1a',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginLeft: 4,
                }}>
                  {item.type === 'todo' && <CheckSquare size={13} style={{ color: item.color }} />}
                  {item.type === 'canvas' && <BookOpen size={13} style={{ color: item.color }} />}
                  {(item.type === 'event' || item.type === 'class') && <CalendarDays size={13} style={{ color: item.color }} />}
                  {(item.type === 'custom-list' || item.type === 'custom-list-item') && <ListChecks size={13} style={{ color: item.color }} />}
                </div>

                {/* Content */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{
                      fontSize: '0.86rem',
                      fontWeight: 700,
                      color: 'var(--text)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      maxWidth: '100%',
                    }}>
                      {item.title}
                    </span>
                    {/* Priority dot for todos. Low stays unmarked here — the agenda is a
                        day at a time, where the point is what's coming up, not a triage
                        list; the task panel is where all three levels are shown. */}
                    {item.type === 'todo' && item.priority && item.priority !== 'low' && (
                      <span
                        title={`${priorityMeta(item.priority)?.label} priority`}
                        style={{
                          width: 6, height: 6, borderRadius: '50%',
                          background: priorityMeta(item.priority)?.color || '#94a3b8',
                          flexShrink: 0,
                          display: 'inline-block',
                        }}
                      />
                    )}
                  </div>

                  {/* Subtitle row */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 3, flexWrap: 'wrap' }}>
                    {/* Under one "Overdue" heading the original due date is the
                        only thing distinguishing a week-late item from a
                        day-late one, so each row carries its own. */}
                    {item.overdue && item.dueDateStr && (
                      <span style={{ fontSize: '0.72rem', color: '#ef4444', fontWeight: 700 }}>
                        {overdueLabel(item.dueDateStr)}
                      </span>
                    )}
                    {!item.allDay && item.subtitle && (
                      <span style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: '0.74rem', color: 'var(--text-3)', fontWeight: 600 }}>
                        <Clock size={10} />
                        {item.subtitle}
                      </span>
                    )}
                    {item.allDay && item.subtitle && (
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-3)', fontWeight: 500 }}>
                        {item.subtitle}
                      </span>
                    )}
                    {item.location && <AgendaLocation location={item.location} />}
                    {item.professor && (
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-3)' }}>
                        Prof. {item.professor}
                      </span>
                    )}
                  </div>
                </div>

                {/* Type badge */}
                <div style={{
                  flexShrink: 0,
                  fontSize: '0.62rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  color: item.color,
                  background: item.color + '1a',
                  padding: '2px 7px',
                  borderRadius: 999,
                  alignSelf: 'flex-start',
                  marginTop: 2,
                }}>
                  {item.type === 'event' ? 'Event'
                    : item.type === 'todo' ? 'Task'
                    : item.type === 'canvas' ? 'Canvas'
                    : item.type === 'custom-list' ? 'List'
                    : item.type === 'custom-list-item' ? 'List Item'
                    : 'Class'}
                </div>
              </button>
            ))}
          </div>
        </div>
        )
      })}
    </div>
  )
}
