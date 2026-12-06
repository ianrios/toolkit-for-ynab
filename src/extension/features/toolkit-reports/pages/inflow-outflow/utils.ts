import { YNABTransaction } from 'toolkit/types/ynab/data/transaction';

/**
 * Monthly cash flow totals, held as parallel arrays so they can be handed straight to
 * Highcharts series. Every array has one entry per month and shares an index with
 * `monthKeys`, which holds the ISO date of the first day of each month.
 */
export type MonthlyFlows = {
  monthKeys: string[];
  inflows: number[];
  outflows: number[];
};

const emptyFlows = (): MonthlyFlows => ({ monthKeys: [], inflows: [], outflows: [] });

/**
 * Bucket transactions into calendar months, splitting each month's total by sign:
 * positive amounts into `inflows`, negative amounts into `outflows` (kept negative).
 *
 * Transfers between two on-budget accounts are skipped because they move money within the
 * budget rather than in or out of it. Transfers to tracking accounts are NOT skipped: YNAB
 * does not treat those as on-budget transfers, so both legs are counted.
 *
 * Transactions must already be sorted by date.
 */
export function aggregateMonthlyFlows(transactions: YNABTransaction[]): MonthlyFlows {
  const flows = emptyFlows();

  transactions.forEach((transaction) => {
    if (transaction.isOnBudgetTransfer) {
      return;
    }

    const monthKey = transaction.date.clone().startOfMonth().toISOString();
    let index = flows.monthKeys.lastIndexOf(monthKey);
    if (index === -1) {
      index = flows.monthKeys.length;
      flows.monthKeys.push(monthKey);
      flows.inflows.push(0);
      flows.outflows.push(0);
    }

    if (transaction.amount > 0) {
      flows.inflows[index] += transaction.amount;
    } else {
      flows.outflows[index] += transaction.amount;
    }
  });

  return flows;
}

/**
 * Expand the series so every month in `allMonthKeys` is present, in that order.
 *
 * A month with no transactions had no cash flow, so it is filled with zeroes. Running
 * balance reports such as Net Worth carry the previous month forward instead, because a
 * balance persists when nothing happens; a flow does not.
 */
export function fillMissingMonths(flows: MonthlyFlows, allMonthKeys: string[]): MonthlyFlows {
  const filled = emptyFlows();

  allMonthKeys.forEach((monthKey) => {
    const index = flows.monthKeys.indexOf(monthKey);

    filled.monthKeys.push(monthKey);
    filled.inflows.push(index === -1 ? 0 : flows.inflows[index]);
    filled.outflows.push(index === -1 ? 0 : flows.outflows[index]);
  });

  return filled;
}

/**
 * Every month from `fromKey` to `toKey` inclusive, as ISO first-of-month dates. Returns an
 * empty list when the range is inverted.
 */
export function buildMonthRange(fromKey: string, toKey: string): string[] {
  const monthKeys: string[] = [];
  const cursor = new Date(fromKey);
  const end = new Date(toKey);

  while (cursor.getTime() <= end.getTime()) {
    monthKeys.push(cursor.toISOString());
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }

  return monthKeys;
}

/** Net cash flow per month. Outflows are negative, so this is a sum rather than a subtraction. */
export function calculateNets(flows: MonthlyFlows): number[] {
  return flows.inflows.map((inflow, index) => inflow + flows.outflows[index]);
}

/**
 * Share of each month's inflow that was not spent, as a 0–1 ratio. Months that spent more
 * than they took in report 0 rather than a negative ratio, so the series stays on a
 * percentage axis.
 */
export function calculateSavingsRates(flows: MonthlyFlows): number[] {
  return flows.inflows.map((inflow, index) => {
    const outflow = Math.abs(flows.outflows[index]);
    if (inflow <= 0 || outflow > inflow) {
      return 0;
    }

    return 1 - outflow / inflow;
  });
}
