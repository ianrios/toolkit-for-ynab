import {
  aggregateMonthlyFlows,
  buildMonthRange,
  calculateNets,
  calculateSavingsRates,
  fillMissingMonths,
  MonthlyFlows,
} from './utils';
import { YNABTransaction } from 'toolkit/types/ynab/data/transaction';

const monthKey = (year: number, month: number) =>
  new Date(Date.UTC(year, month - 1, 1)).toISOString();

/**
 * Minimal transaction stub exposing only what the aggregation reads: an amount, the
 * on-budget-transfer flag, and a date that can report its own start-of-month.
 */
function makeTransaction(input: {
  date: string;
  amount: number;
  isOnBudgetTransfer?: boolean;
}): YNABTransaction {
  const startOfMonth = { toISOString: () => input.date };

  return {
    amount: input.amount,
    isOnBudgetTransfer: input.isOnBudgetTransfer ?? false,
    date: { clone: () => ({ startOfMonth: () => startOfMonth }) },
  } as unknown as YNABTransaction;
}

describe('inflow-outflow aggregation utils', () => {
  describe('aggregateMonthlyFlows', () => {
    it('returns empty series for no transactions', () => {
      expect(aggregateMonthlyFlows([])).toEqual({ monthKeys: [], inflows: [], outflows: [] });
    });

    it('splits a month into inflows and outflows by sign, keeping outflows negative', () => {
      const flows = aggregateMonthlyFlows([
        makeTransaction({ date: monthKey(2026, 1), amount: 1000 }),
        makeTransaction({ date: monthKey(2026, 1), amount: -250 }),
        makeTransaction({ date: monthKey(2026, 1), amount: -100 }),
      ]);

      expect(flows).toEqual({
        monthKeys: [monthKey(2026, 1)],
        inflows: [1000],
        outflows: [-350],
      });
    });

    it('keeps a separate bucket per month', () => {
      const flows = aggregateMonthlyFlows([
        makeTransaction({ date: monthKey(2026, 1), amount: 100 }),
        makeTransaction({ date: monthKey(2026, 2), amount: 200 }),
      ]);

      expect(flows.monthKeys).toEqual([monthKey(2026, 1), monthKey(2026, 2)]);
      expect(flows.inflows).toEqual([100, 200]);
    });

    it('ignores transfers between on-budget accounts', () => {
      const flows = aggregateMonthlyFlows([
        makeTransaction({ date: monthKey(2026, 1), amount: 500 }),
        makeTransaction({ date: monthKey(2026, 1), amount: -500, isOnBudgetTransfer: true }),
      ]);

      expect(flows.inflows).toEqual([500]);
      expect(flows.outflows).toEqual([0]);
    });

    it('treats a zero amount as an outflow bucket entry, leaving totals unchanged', () => {
      const flows = aggregateMonthlyFlows([
        makeTransaction({ date: monthKey(2026, 1), amount: 0 }),
      ]);

      expect(flows.inflows).toEqual([0]);
      expect(flows.outflows).toEqual([0]);
    });
  });

  describe('buildMonthRange', () => {
    it('includes both ends of the range', () => {
      expect(buildMonthRange(monthKey(2026, 1), monthKey(2026, 3))).toEqual([
        monthKey(2026, 1),
        monthKey(2026, 2),
        monthKey(2026, 3),
      ]);
    });

    it('crosses a year boundary', () => {
      expect(buildMonthRange(monthKey(2026, 11), monthKey(2027, 1))).toEqual([
        monthKey(2026, 11),
        monthKey(2026, 12),
        monthKey(2027, 1),
      ]);
    });

    it('returns a single month when both ends match', () => {
      expect(buildMonthRange(monthKey(2026, 5), monthKey(2026, 5))).toEqual([monthKey(2026, 5)]);
    });

    it('returns nothing for an inverted range', () => {
      expect(buildMonthRange(monthKey(2026, 5), monthKey(2026, 1))).toEqual([]);
    });
  });

  describe('fillMissingMonths', () => {
    const flows: MonthlyFlows = {
      monthKeys: [monthKey(2026, 1), monthKey(2026, 3)],
      inflows: [100, 300],
      outflows: [-50, -150],
    };

    it('orders the series by the requested months', () => {
      const filled = fillMissingMonths(flows, [
        monthKey(2026, 1),
        monthKey(2026, 2),
        monthKey(2026, 3),
      ]);

      expect(filled.monthKeys).toEqual([monthKey(2026, 1), monthKey(2026, 2), monthKey(2026, 3)]);
    });

    it('carries the previous month forward into a month with no transactions', () => {
      const filled = fillMissingMonths(flows, [
        monthKey(2026, 1),
        monthKey(2026, 2),
        monthKey(2026, 3),
      ]);

      expect(filled.inflows).toEqual([100, 100, 300]);
      expect(filled.outflows).toEqual([-50, -50, -150]);
    });

    it('uses zero when the first requested month has no transactions', () => {
      const filled = fillMissingMonths(flows, [monthKey(2025, 12), monthKey(2026, 1)]);

      expect(filled.inflows).toEqual([0, 100]);
      expect(filled.outflows).toEqual([0, -50]);
    });
  });

  describe('calculateNets', () => {
    it('adds the negative outflow to the inflow', () => {
      expect(
        calculateNets({
          monthKeys: [monthKey(2026, 1), monthKey(2026, 2)],
          inflows: [1000, 500],
          outflows: [-400, -900],
        }),
      ).toEqual([600, -400]);
    });
  });

  describe('calculateSavingsRates', () => {
    it('reports the share of inflow left unspent', () => {
      expect(
        calculateSavingsRates({
          monthKeys: [monthKey(2026, 1)],
          inflows: [1000],
          outflows: [-250],
        }),
      ).toEqual([0.75]);
    });

    it('reports 0 for a month that overspent its inflow', () => {
      expect(
        calculateSavingsRates({
          monthKeys: [monthKey(2026, 1)],
          inflows: [1000],
          outflows: [-1200],
        }),
      ).toEqual([0]);
    });

    it('reports 0 rather than dividing by zero inflow', () => {
      expect(
        calculateSavingsRates({
          monthKeys: [monthKey(2026, 1)],
          inflows: [0],
          outflows: [-100],
        }),
      ).toEqual([0]);
    });
  });
});
