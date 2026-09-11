import type { Bundle } from '../../../shared/types';
import { KV, Note } from '../ui';
import { fmt, fmtP } from '../util';

const QS_LABELS: Record<string, string> = {
  qsori: 'original series',
  qsorievadj: 'original, extreme-value adjusted',
  qsrsd: 'regARIMA residuals',
  qssadj: 'seasonally adjusted',
  qssadjevadj: 'SA, extreme-value adjusted',
  qsirr: 'irregular',
  qsirrevadj: 'irregular, extreme-value adjusted',
  qssori: 'original (full span)',
  qssorievadj: 'original ev-adj (full span)',
  qssrsd: 'residuals (full span)',
  qsssadj: 'SA (full span)',
  qsssadjevadj: 'SA ev-adj (full span)',
  qssirr: 'irregular (full span)',
  qssirrevadj: 'irregular ev-adj (full span)',
};

const M_HELP: Record<string, string> = {
  m1: 'contribution of the irregular over three months',
  m2: 'contribution of the irregular to the stationary portion',
  m3: 'month-to-month change in irregular vs trend',
  m4: 'autocorrelation in the irregular',
  m5: 'months for cyclical dominance',
  m6: 'year-to-year change in irregular vs seasonal',
  m7: 'moving seasonality relative to stable seasonality',
  m8: 'size of year-to-year fluctuations in the seasonal',
  m9: 'linear movement in the seasonal',
  m10: 'same as M8, recent years',
  m11: 'same as M9, recent years',
};

export function DiagnosticsTab({ b }: { b: Bundle }) {
  const d = b.diagnostics;
  const qsRows = d.qs ? Object.entries(d.qs) : [];
  return (
    <div className="cols">
      <div>
        <h3>QS test for seasonality (H0: no seasonality)</h3>
        <table className="grid">
          <thead>
            <tr>
              <th>series</th>
              <th className="num">QS</th>
              <th className="num">p</th>
            </tr>
          </thead>
          <tbody>
            {qsRows.map(([k, [stat, p]]) => (
              <tr key={k}>
                <td title={k}>{QS_LABELS[k] ?? k}</td>
                <td className="num">{fmt(stat, 2)}</td>
                <td className={`num ${/sadj|irr|rsd/.test(k) && (p ?? 1) < 0.01 ? 'bad' : ''}`}>{fmtP(p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted">Low p for the SA, irregular or residual rows means residual seasonality.</p>
        <h3>Residuals</h3>
        <KV
          items={[
            ...Object.entries(d.lbq).map(([lag, v]) => [`Ljung-Box lag ${lag}`, `${fmt(v[0], 2)}${v.length > 1 ? ` (p ${fmtP(v[1])})` : ''}`] as [string, string]),
            ['skewness', fmt(d.normality.skewness, 3)],
            ['kurtosis', fmt(d.normality.kurtosis, 3)],
            ['normality test p', fmtP(d.normality.test)],
          ]}
        />
      </div>
      <div>
        {d.m ? (
          <>
            <h3>X-11 quality statistics (acceptable when below 1)</h3>
            <table className="grid">
              <tbody>
                {Object.entries(d.m).map(([k, v]) => (
                  <tr key={k}>
                    <td>{k.toUpperCase()}</td>
                    <td className={`num ${(v ?? 0) > 1 ? 'bad' : ''}`}>{fmt(v, 3)}</td>
                    <td className="muted">{M_HELP[k]}</td>
                  </tr>
                ))}
                <tr>
                  <td>Q</td>
                  <td className={`num ${(d.q ?? 0) > 1 ? 'bad' : ''}`}>{fmt(d.q, 3)}</td>
                  <td className="muted">weighted average of M1–M11</td>
                </tr>
                <tr>
                  <td>Q2</td>
                  <td className={`num ${(d.q2 ?? 0) > 1 ? 'bad' : ''}`}>{fmt(d.q2, 3)}</td>
                  <td className="muted">Q without M2</td>
                </tr>
              </tbody>
            </table>
            {d.x11 && (
              <>
                <h3>X-11 filters and F-tests</h3>
                <KV
                  items={[
                    ['seasonal filter', d.x11.seasonalma],
                    ['trend filter', d.x11.trendma],
                    ['final trend filter', d.x11.finaltrendma],
                    ['I/S ratio (MSR)', d.x11.sfmsr],
                    ['F stable seasonality (B1)', fmt(d.x11.f_seasonal, 2)],
                    ['F moving seasonality', fmt(d.x11.f_moving, 2)],
                    ['Kruskal-Wallis', fmt(d.x11.kw, 2)],
                    ['identifiable seasonality', d.x11.idseasonal],
                  ]}
                />
              </>
            )}
          </>
        ) : (
          <Note>M and Q statistics exist for X-11 runs only. This series uses SEATS.</Note>
        )}
        <h3>Adjustment</h3>
        <KV
          items={[
            ['mode', d.samode],
            ['final mode', d.finmode],
            ['transform', b.transform],
            ['method', b.method],
            ['run at', b.run_at],
          ]}
        />
      </div>
    </div>
  );
}
