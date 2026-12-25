import type { Scoreboard } from '../../../server/src/shared/types';

interface ScorecardTableProps {
  scoreboard: Scoreboard | null;
  mode: 'scorecard' | 'summary';
}

export function ScorecardTable({ scoreboard, mode }: ScorecardTableProps) {
  if (!scoreboard) {
    return (
      <div className="rounded-[28px] bg-[#232120] p-5 text-center text-xs text-white/60 ring-1 ring-white/[0.06]">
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
        className="space-y-3 rounded-[28px] bg-[#232120] p-4 ring-1 ring-white/[0.06]"
      >
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-[14px] bg-[#1a1816] p-3 text-center ring-1 ring-white/[0.06]">
            <div className="text-[11px] uppercase tracking-wider text-white/50">Fours</div>
            <div className="mt-1 tabular-nums text-xl font-bold text-amber-300">{fours}</div>
          </div>
          <div className="rounded-[14px] bg-[#1a1816] p-3 text-center ring-1 ring-white/[0.06]">
            <div className="text-[11px] uppercase tracking-wider text-white/50">Sixes</div>
            <div className="mt-1 tabular-nums text-xl font-bold text-[#F2F25A]">{sixes}</div>
          </div>
          <div className="rounded-[14px] bg-[#1a1816] p-3 text-center ring-1 ring-white/[0.06]">
            <div className="text-[11px] uppercase tracking-wider text-white/50">Extras</div>
            <div className="mt-1 tabular-nums text-xl font-bold text-white">{extras}</div>
          </div>
        </div>

        {topBatter && (
          <div className="flex items-center justify-between rounded-[14px] bg-[#1a1816] px-4 py-3 text-xs ring-1 ring-white/[0.06]">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-white/50">Top Batter</div>
              <div className="font-bold text-white">{topBatter.name}</div>
            </div>
            <div className="tabular-nums font-bold text-[#F2F25A]">
              {topBatter.runs} ({topBatter.ballsFaced}) • SR {topBatter.strikeRate}
            </div>
          </div>
        )}

        {topBowler && (
          <div className="flex items-center justify-between rounded-[14px] bg-[#1a1816] px-4 py-3 text-xs ring-1 ring-white/[0.06]">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-white/50">Top Bowler</div>
              <div className="font-bold text-white">{topBowler.name}</div>
            </div>
            <div className="tabular-nums font-bold text-amber-300">
              {topBowler.wickets}/{topBowler.runsConceded} ({topBowler.overs})
            </div>
          </div>
        )}
      </section>
    );
  }

  const battingTeam = scoreboard.innings === 2 ? 'Australia' : 'India';
  const bowlingTeam = scoreboard.innings === 2 ? 'India' : 'Australia';

  return (
    <section
      aria-label="Full innings scorecard"
      className="space-y-4 rounded-[28px] bg-[#232120] p-4 ring-1 ring-white/[0.06]"
    >
      <div>
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-y-1.5 text-left text-xs">
            <thead>
              <tr className="text-[11px] uppercase tracking-wider text-white/50">
                <th className="py-1 pr-2 font-bold text-white">{battingTeam}</th>
                <th className="px-1.5 py-1 text-center font-semibold">R</th>
                <th className="px-1.5 py-1 text-center font-semibold">B</th>
                <th className="px-1.5 py-1 text-center font-semibold">4S</th>
                <th className="px-1.5 py-1 text-center font-semibold">6S</th>
                <th className="py-1 pl-1.5 text-right font-semibold">SR</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {scoreboard.batters.map((b) => (
                <tr key={b.name}>
                  <td className="py-1.5 pr-2 font-medium text-white">
                    {b.name}
                    {!b.out && <span className="ml-0.5 text-[#F2F25A]">*</span>}
                  </td>
                  <td className="px-1 text-center">
                    <span className="inline-block min-w-7 rounded-full bg-[#2e2c2a] px-2 py-1 font-bold text-white">
                      {b.runs}
                    </span>
                  </td>
                  <td className="px-1 text-center">
                    <span className="inline-block min-w-7 rounded-full bg-[#2e2c2a] px-2 py-1 text-white/80">
                      {b.ballsFaced}
                    </span>
                  </td>
                  <td className="px-1 text-center">
                    <span className="inline-block min-w-7 rounded-full bg-[#2e2c2a] px-2 py-1 text-white/80">
                      {b.fours}
                    </span>
                  </td>
                  <td className="px-1 text-center">
                    <span className="inline-block min-w-7 rounded-full bg-[#2e2c2a] px-2 py-1 text-white/80">
                      {b.sixes}
                    </span>
                  </td>
                  <td className="py-1.5 pl-1.5 text-right font-semibold text-white/80">
                    {Math.round(b.strikeRate)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="border-t border-white/[0.06] pt-3">
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-y-1.5 text-left text-xs">
            <thead>
              <tr className="text-[11px] uppercase tracking-wider text-white/50">
                <th className="py-1 pr-2 font-bold text-white">{bowlingTeam}</th>
                <th className="px-1.5 py-1 text-center font-semibold">O</th>
                <th className="px-1.5 py-1 text-center font-semibold">M</th>
                <th className="px-1.5 py-1 text-center font-semibold">R</th>
                <th className="px-1.5 py-1 text-center font-semibold">W</th>
                <th className="py-1 pl-1.5 text-right font-semibold">EC</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {scoreboard.bowlers.map((bw) => (
                <tr key={bw.name}>
                  <td className="py-1.5 pr-2 font-medium text-white">{bw.name}</td>
                  <td className="px-1 text-center">
                    <span className="inline-block min-w-8 rounded-full bg-[#2e2c2a] px-2 py-1 text-white/80">
                      {bw.overs}
                    </span>
                  </td>
                  <td className="px-1 text-center">
                    <span className="inline-block min-w-7 rounded-full bg-[#2e2c2a] px-2 py-1 text-white/80">
                      0
                    </span>
                  </td>
                  <td className="px-1 text-center">
                    <span className="inline-block min-w-7 rounded-full bg-[#2e2c2a] px-2 py-1 text-white/80">
                      {bw.runsConceded}
                    </span>
                  </td>
                  <td className="px-1 text-center">
                    <span className="inline-block min-w-7 rounded-full bg-[#2e2c2a] px-2 py-1 font-bold text-white">
                      {bw.wickets}
                    </span>
                  </td>
                  <td className="py-1.5 pl-1.5 text-right font-semibold text-white/80">
                    {bw.economy.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
