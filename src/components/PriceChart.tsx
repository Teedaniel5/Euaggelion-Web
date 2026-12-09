"use client";

import { useEffect, useRef } from "react";
import { createChart, type IChartApi } from "lightweight-charts";

export function PriceChart({ candles }: { candles: { time: number; open: number; high: number; low: number; close: number }[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const chart = createChart(ref.current, {
      layout: { background: { color: "transparent" }, textColor: "#8b96ab" },
      grid: { vertLines: { color: "rgba(255,255,255,0.04)" }, horzLines: { color: "rgba(255,255,255,0.04)" } },
      timeScale: { timeVisible: true, borderColor: "rgba(255,255,255,0.08)" },
      rightPriceScale: { borderColor: "rgba(255,255,255,0.08)" },
      crosshair: { mode: 0 },
      height: 380,
      autoSize: true,
    });
    chartRef.current = chart;
    const series = chart.addCandlestickSeries({
      upColor: "#22d3a5",
      downColor: "#f4526a",
      borderUpColor: "#22d3a5",
      borderDownColor: "#f4526a",
      wickUpColor: "#22d3a5",
      wickDownColor: "#f4526a",
    });
    if (candles.length) {
      series.setData(candles.map((c) => ({ time: c.time as any, open: c.open, high: c.high, low: c.low, close: c.close })));
      chart.timeScale().fitContent();
    }
    return () => {
      chart.remove();
      chartRef.current = null;
    };
  }, [candles]);

  return <div ref={ref} className="h-[380px] w-full" />;
}
