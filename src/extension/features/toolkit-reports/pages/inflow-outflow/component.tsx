import Highcharts from 'highcharts';
import * as React from 'react';
import { formatCurrency } from 'toolkit/extension/utils/currency';
import { localizedMonthAndYear, sortByDate } from 'toolkit/extension/utils/date';
import { l10n } from 'toolkit/extension/utils/toolkit';
import { Legend } from './components/legend';
import { ReportContextType } from '../../common/components/report-context';
import {
  aggregateMonthlyFlows,
  buildMonthRange,
  calculateNets,
  calculateSavingsRates,
  fillMissingMonths,
} from './utils';

type InflowOutflowState = {
  chart?: Highcharts.Chart;
  hoveredData?: {
    label: string;
    inflows: number;
    outflows: number;
    diffs: number;
    savings: number;
  };
  reportData: {
    inflows: number[];
    outflows: number[];
    diffs: number[];
    savings: number[];
    labels: string[];
  };
};

export class InflowOutflowComponent extends React.Component<
  Pick<ReportContextType, 'filters' | 'filteredTransactions'>,
  InflowOutflowState
> {
  state: InflowOutflowState = {
    reportData: {
      inflows: [],
      outflows: [],
      diffs: [],
      savings: [],
      labels: [],
    },
  };

  componentDidMount() {
    this._calculateData();
  }

  componentDidUpdate(prevProps: Pick<ReportContextType, 'filters' | 'filteredTransactions'>) {
    if (
      this.props.filters !== prevProps.filters ||
      this.props.filteredTransactions !== prevProps.filteredTransactions
    ) {
      this._calculateData();
    }
  }

  render() {
    return (
      <div className="tk-flex tk-flex-column tk-flex-grow">
        <div className="tk-flex tk-justify-content-end">
          {this.state.hoveredData && (
            <Legend
              label={this.state.hoveredData.label}
              inflows={this.state.hoveredData.inflows}
              outflows={this.state.hoveredData.outflows}
              diffs={this.state.hoveredData.diffs}
              savings={this.state.hoveredData.savings}
            />
          )}
        </div>
        <div className="tk-highcharts-report-container" id="tk-inflow-outflow-chart" />
      </div>
    );
  }

  _renderReport = () => {
    const _this = this;
    const { inflows, outflows, diffs, savings, labels } = this.state.reportData;

    const pointHover = {
      events: {
        mouseOver: function (this: Highcharts.Point) {
          _this.setState({
            hoveredData: {
              label: labels[this.index],
              inflows: inflows[this.index],
              outflows: outflows[this.index],
              diffs: diffs[this.index],
              savings: savings[this.index],
            },
          });
        },
      },
    };

    // Highcharts keeps the previous instance alive (and its listeners attached to the
    // container) unless it is destroyed, so every re-render would leak one chart.
    this.state.chart?.destroy();

    const chart = new Highcharts.Chart({
      credits: { enabled: false },
      chart: {
        backgroundColor: 'transparent',
        renderTo: 'tk-inflow-outflow-chart',
      },
      legend: { enabled: false },
      title: { text: '' },
      tooltip: { enabled: false },
      xAxis: {
        categories: labels,
        labels: {
          style: { color: 'var(--labelPrimary)' },
        },
      },
      yAxis: {
        title: { text: '' },
        labels: {
          formatter: function () {
            return formatCurrency(this.value);
          },
          style: { color: 'var(--labelPrimary)' },
        },
      },
      plotOptions: {
        column: {
          grouping: false,
        },
        series: {
          states: {
            inactive: {
              enabled: false,
            },
          },
        },
      },
      series: [
        {
          id: 'inflows',
          type: 'column',
          name: l10n('toolkit.inflows', 'Inflows'),
          color: 'rgba(142,208,223,1)',
          data: inflows,
          pointPadding: 0,
          point: pointHover,
        },
        {
          id: 'outflows',
          type: 'column',
          name: l10n('toolkit.outflows', 'Outflows'),
          color: 'rgba(234,106,81,1)',
          data: outflows,
          pointPadding: 0,
          point: pointHover,
        },
        {
          id: 'diffs',
          type: 'area',
          name: l10n('toolkit.diff', 'Difference'),
          fillColor: 'rgba(244,248,226,0.5)',
          negativeFillColor: 'rgba(247, 220, 218, 0.5)',
          data: diffs,
          point: pointHover,
        },
      ],
    });

    this.setState({ chart });
  };

  _calculateData() {
    if (!this.props.filters) {
      return;
    }

    const transactions = this.props.filteredTransactions.slice().sort(sortByDate);
    const { fromDate, toDate } = this.props.filters.dateFilter;

    // Every month the report can show: from the first transaction's month through the end
    // of the date filter, so months with no activity still get a slot.
    const monthDates = [];
    if (transactions.length) {
      const cursor = transactions[0].date.clone().startOfMonth();
      const lastFilterMonth = toDate.clone().addMonths(1).startOfMonth();
      while (cursor.isBefore(lastFilterMonth)) {
        monthDates.push(cursor.clone());
        cursor.addMonths(1);
      }
    }

    const flows = fillMissingMonths(
      aggregateMonthlyFlows(transactions),
      monthDates.map((month) => month.toISOString()),
    );
    const labels = monthDates.map((month) => localizedMonthAndYear(month));
    const { inflows, outflows } = flows;

    let startIndex = labels.findIndex((label) => label === localizedMonthAndYear(fromDate));
    startIndex = startIndex === -1 ? 0 : startIndex;
    let endIndex = labels.findIndex((label) => label === localizedMonthAndYear(toDate));
    endIndex = endIndex === -1 ? labels.length + 1 : endIndex + 1;

    const filteredLabels = labels.slice(startIndex, endIndex);
    const filteredOutflows = outflows.slice(startIndex, endIndex);
    const filteredInflows = inflows.slice(startIndex, endIndex);
    const filteredFlows = {
      monthKeys: flows.monthKeys.slice(startIndex, endIndex),
      inflows: filteredInflows,
      outflows: filteredOutflows,
    };
    const filteredDiffs = calculateNets(filteredFlows);
    const filteredSavings = calculateSavingsRates(filteredFlows);

    // The legend opens on the last month in range. Index into the filtered series with the
    // filtered length: the unfiltered lengths used before pointed past the end of these
    // arrays whenever the date filter trimmed the range, blanking the legend.
    const lastIndex = filteredLabels.length - 1;

    this.setState(
      {
        hoveredData: {
          label: filteredLabels[lastIndex] || '',
          inflows: filteredInflows[lastIndex] || 0,
          outflows: filteredOutflows[lastIndex] || 0,
          diffs: filteredDiffs[lastIndex] || 0,
          savings: filteredSavings[lastIndex] || 0,
        },
        reportData: {
          labels: filteredLabels,
          outflows: filteredOutflows,
          inflows: filteredInflows,
          diffs: filteredDiffs,
          savings: filteredSavings,
        },
      },
      this._renderReport,
    );
  }
}
