"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import type { ExperimentResult } from "@/lib/types";

export default function ExperimentChart({
  results,
}: {
  results: ExperimentResult[];
}) {
  const data = results.map((r) => ({
    name:
      r.variant === "broken"
        ? "Incident"
        : r.variant === "control"
          ? "Control"
          : "Repair",
    completion: Math.round(r.successRate),
    integrity: Math.round(
      (100 * r.checks.filter((c) => c.passed).length) /
        Math.max(r.checks.length, 1),
    ),
  }));
  return (
    <div className="comparison-chart">
      <ResponsiveContainer width="100%" height={260}>
        <BarChart
          data={data}
          margin={{ top: 12, right: 12, left: 0, bottom: 10 }}
          barGap={5}
        >
          <CartesianGrid
            strokeDasharray="3 5"
            vertical={false}
            stroke="#e7ebee"
          />
          <XAxis
            dataKey="name"
            tick={{ fontSize: 15, fill: "#6b7785" }}
            height={55}
            interval={0}
            axisLine={false}
            tickLine={false}
            dy={7}
          />
          <YAxis
            domain={[0, 100]}
            tickFormatter={(v) => `${v}%`}
            tick={{ fontSize: 14, fill: "#8b95a3" }}
            width={62}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={{ fill: "#f6f8fa" }}
            contentStyle={{
              borderRadius: 10,
              border: "1px solid #e6eaef",
              fontSize: 17,
            }}
            formatter={(v, name) => [
              `${v}%`,
              name === "completion"
                ? "HTTP success"
                : "Invariant checks passed",
            ]}
          />
          <Bar
            dataKey="completion"
            name="completion"
            fill="#a7b8dd"
            radius={[4, 4, 0, 0]}
            maxBarSize={48}
            isAnimationActive={false}
          />
          <Bar
            dataKey="integrity"
            name="integrity"
            fill="#3c765b"
            radius={[4, 4, 0, 0]}
            maxBarSize={48}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
      <div className="chart-legend">
        <span>
          <i style={{ background: "#a7b8dd" }} />
          HTTP success
        </span>
        <span>
          <i style={{ background: "#3c765b" }} />
          Business checks passed
        </span>
      </div>
    </div>
  );
}
