import { it } from 'vitest'
import assert from 'node:assert/strict';
import {
  activityDaySchema,
  activityDaysSchema,
  activityTarget,
  periodTarget,
} from '../src/domain/activity.ts';

it('activityDaySchemaはextraKcalの0と1000を許容し、1001・負数・小数・不正kind・余分なキーを拒否する', () => {
  assert.deepEqual(activityDaySchema.parse({ date: '2026-04-01', kind: 'rest', extraKcal: 0 }), {
    date: '2026-04-01',
    kind: 'rest',
    extraKcal: 0,
  });
  assert.deepEqual(activityDaySchema.parse({ date: '2026-04-02', kind: 'training', extraKcal: 1000 }), {
    date: '2026-04-02',
    kind: 'training',
    extraKcal: 1000,
  });

  assert.throws(() => activityDaySchema.parse({ date: '2026-04-01', kind: 'rest', extraKcal: 1001 }));
  assert.throws(() => activityDaySchema.parse({ date: '2026-04-01', kind: 'rest', extraKcal: -1 }));
  assert.throws(() => activityDaySchema.parse({ date: '2026-04-01', kind: 'rest', extraKcal: 12.5 }));
  assert.throws(() => activityDaySchema.parse({ date: '2026-04-01', kind: 'invalid' as any, extraKcal: 100 }));
  assert.throws(() => activityDaySchema.parse({ date: '2026-04-01', kind: 'rest', extraKcal: 100, note: 'x' } as any));
});

it('activityDaysSchemaは重複日付と366件以上を拒否する', () => {
  assert.throws(
    () =>
      activityDaysSchema.parse([
        { date: '2026-04-01', kind: 'rest', extraKcal: 0 },
        { date: '2026-04-01', kind: 'usual', extraKcal: 100 },
      ]),
    /同じ日付の活動記録が重複しています/
  );

  const days366 = Array.from({ length: 366 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
    return { date: d, kind: 'usual', extraKcal: 0 };
  });
  assert.throws(() => activityDaysSchema.parse(days366));
});

it('activityTargetはkcal以外とmax種別を素通りし、min/rangeへextraを加算し記録なし日は0とする', () => {
  const member = {
    nutritionTargets: {
      kcal: { kind: 'range', min: 1800, max: 2000 },
      protein: { kind: 'min', min: 60 },
      sodium: { kind: 'max', max: 2000 },
    } as any,
    activityDays: [{ date: '2026-04-01', kind: 'active' as const, extraKcal: 250 }],
  };

  assert.deepEqual(activityTarget(member, 'protein' as any, '2026-04-01'), { kind: 'min', min: 60 });
  assert.deepEqual(activityTarget(member, 'kcal' as any, '2026-04-01'), { kind: 'range', min: 2050, max: 2250 });
  assert.deepEqual(activityTarget(member, 'kcal' as any, '2026-04-02'), { kind: 'range', min: 1800, max: 2000 });

  const minOnlyMember = {
    nutritionTargets: { kcal: { kind: 'min', min: 1500 } } as any,
    activityDays: [{ date: '2026-04-01', kind: 'training' as const, extraKcal: 300 }],
  };
  assert.deepEqual(activityTarget(minOnlyMember, 'kcal' as any, '2026-04-01'), { kind: 'min', min: 1800 });

  const maxOnlyMember = {
    nutritionTargets: { kcal: { kind: 'max', max: 2200 } } as any,
    activityDays: [{ date: '2026-04-01', kind: 'training' as const, extraKcal: 300 }],
  };
  assert.deepEqual(activityTarget(maxOnlyMember, 'kcal' as any, '2026-04-01'), { kind: 'max', max: 2200 });
});

it('periodTargetは期間平均のextraを小数含めて加算し、dates空ではbaseを返す', () => {
  const member = {
    nutritionTargets: { kcal: { kind: 'range', min: 1800, max: 2000 } } as any,
    activityDays: [
      { date: '2026-04-01', kind: 'active' as const, extraKcal: 100 },
      { date: '2026-04-02', kind: 'rest' as const, extraKcal: 0 },
      { date: '2026-04-03', kind: 'usual' as const, extraKcal: 200 },
    ],
  };

  // (100 + 0 + 0) / 3 = 33.333...
  const avg = periodTarget(member, 'kcal' as any, ['2026-04-01', '2026-04-02', '2026-04-04']) as any;
  assert.ok(Math.abs(avg.min - (1800 + 100 / 3)) < 1e-9);
  assert.ok(Math.abs(avg.max - (2000 + 100 / 3)) < 1e-9);

  assert.deepEqual(periodTarget(member, 'kcal' as any, []), { kind: 'range', min: 1800, max: 2000 });
});
