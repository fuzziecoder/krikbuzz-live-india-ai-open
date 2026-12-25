import type { Scoreboard } from '../../../server/src/shared/types';

interface ScorecardTableProps {
  scoreboard: Scoreboard | null;
  mode: 'scorecard' | 'summary';
}

export function ScorecardTable({ scoreboard, mode }: ScorecardTableProps) {
  if (!scoreboard) {
    return (
      <div className="rounded-3xl bg-[#0b101b] p-5 text-center text-xs text-slate-400 ring-1 ring-white/10">
        Waiting for innings data…
      </div>
    );
  }

  if (mode === 'summary') {
    const fours = scoreboard.batters.reduce((s, b) => s + b.fours, 0);
    const sixes = scoreboard.batters.reduce((s, b) => s + b.sixes, 0);
    const totalBat = scoreboard.batters.reduce((s, b) => s + b.runs, 0);
    const extras = Math.max(0, scoreboard.runs - totalBat);
    const topBatter = [...scoreboard.batters].sort((a, b) => b.runs - a.runs)[0];
    const topBowler = [...scoreboard.bowlers].sort(
      (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded,
    )[0];

    return (
      <section
        aria-label="Innings summary"
        className="space-y-3 rounded-3xl bg-[#0b101b] p-4 ring-1 ring-white/10"
      >
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-black/30 p-3 text-center ring-1 ring-white/5">
            <div className="text-[11px] text-slate-400">Fours</div>
            <div className="mt-1 tabular-nums text-xl font-black text-amber-300">{fours}</div>
          </div>
          <div className="rounded-2xl bg-black/30 p-3 text-center ring-1 ring-white/5">
            <div className="text-[11px] text-slate-400">Sixes</div>
            <div className="mt-1 tabular-nums text-xl font-black text-[#c4f53b]">{sixes}</div>
          </div>
          <div className="rounded-2xl bg-black/30 p-3 text-center ring-1 ring-white/5">
            <div className="text-[11px] text-slate-400">Extras</div>
            <div className="mt-1 tabular-nums text-xl font-black text-slate-100">{extras}</div>
          </div>
        </div>

        {topBatter && (
          <div className="flex items-center justify-between rounded-2xl bg-black/30 px-4 py-3 text-xs ring-1 ring-white/5">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Top Batter</div>
              <div className="font-bold text-white">{topBatter.name}</div>
            </div>
            <div className="tabular-nums font-extrabold text-[#c4f53b]">
              {topBatter.runs} ({topBatter.ballsFaced}) • SR {topBatter.strikeRate}
            </div>
          </div>
        )}

        {topBowler && (
          <div className="flex items-center justify-between rounded-2xl bg-black/30 px-4 py-3 text-xs ring-1 ring-white/5">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Top Bowler</div>
              <div className="font-bold text-white">{topBowler.name}</div>
            </div>
            <div className="tabular-nums font-extrabold text-amber-300">
              {topBowler.wickets}/{topBowler.runsConceded} ({topBowler.overs})
            </div>
          </div>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="Full innings scorecard"
      className="space-y-4 rounded-3xl bg-[#0b101b] p-4 ring-1 ring-white/10"
    >
      <div>
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-300">
          Batting
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-[11px] text-slate-400">
              <tr>
                <th className="py-2 pr-2 font-semibold">Batter</th>
                <th className="px-2 py-2 text-right font-semibold">R</th>
                <th className="px-2 py-2 text-right font-semibold">B</th>
                <th className="px-2 py-2 text-right font-semibold">4s</th>
                <th className="px-2 py-2 text-right font-semibold">6s</th>
                <th className="py-2 pl-2 text-right font-semibold">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 tabular-nums">
              {scoreboard.batters.map((b) => (
                <tr key={b.name}>
                  <td className="py-2 pr-2 font-medium text-slate-100">
                    {b.name}
                    {!b.out && <span className="ml-1 text-[#c4f53b]">*</span>}
                  </td>
                  <td className="px-2 py-2 text-right font-bold text-white">{b.runs}</td>
                  <td className="px-2 py-2 text-right text-slate-300">{b.ballsFaced}</td>
                  <td className="px-2 py-2 text-right text-slate-300">{b.fours}</td>
                  <td className="px-2 py-2 text-right text-slate-300">{b.sixes}</td>
                  <td className="py-2 pl-2 text-right text-slate-300">{b.strikeRate.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-300">
          Bowling
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-[11px] text-slate-400">
              <tr>
                <th className="py-2 pr-2 font-semibold">Bowler</th>
                <th className="px-2 py-2 text-right font-semibold">O</th>
                <th className="px-2 py-2 text-right font-semibold">R</th>
                <th className="px-2 py-2 text-right font-semibold">W</th>
                <th className="py-2 pl-2 text-right font-semibold">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 tabular-nums">
              {scoreboard.bowlers.map((bw) => (
                <tr key={bw.name}>
                  <td className="py-2 pr-2 font-medium text-slate-100">{bw.name}</td>
                  <td className="px-2 py-2 text-right text-slate-300">{bw.overs}</td>
                  <td className="px-2 py-2 text-right text-slate-300">{bw.runsConceded}</td>
                  <td className="px-2 py-2 text-right font-bold text-white">{bw.wickets}</td>
                  <td className="py-2 pl-2 text-right text-slate-300">{bw.economy.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
