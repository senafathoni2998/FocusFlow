"use client"

import { useId } from "react"
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer
} from "recharts"
import { useT } from "@/lib/i18n/client"

interface DailyData {
  date: string
  minutes: number
  sessions: number
}

interface TaskStats {
  total: number
  todo: number
  inProgress: number
  completed: number
  highPriority: number
  mediumPriority: number
  lowPriority: number
}

interface SessionStats {
  total: number
  completed: number
  cancelled: number
  totalMinutes: number
}

interface ChartsProps {
  dailyData: DailyData[]
  taskStats: TaskStats
  sessionStats: SessionStats
}

const COLORS = {
  primary: "#0ea5e9",
  success: "#22c55e",
  warning: "#f59e0b",
  danger: "#ef4444"
}

const TASK_STATUS_COLORS = ["#94a3b8", "#0ea5e9", "#22c55e"]

/** How something is divided. The names are below the pie: beside it, the long ones were cut off. */
function Shares({ title, data }: { title: string; data: { name: string; value: number; color: string }[] }) {
  const id = useId()
  const all = data.reduce((sum, { value }) => sum + value, 0)
  return (
    <div className="bg-white rounded-lg shadow-sm p-6">
      <h3 id={id} className="text-lg font-semibold text-gray-900 mb-4">{title}</h3>
      <ResponsiveContainer width="100%" height={200}>
        <PieChart>
          <Pie data={data} cx="50%" cy="50%" outerRadius={90} fill="#8884d8" dataKey="value">
            {data.map(({ name, color }) => (
              <Cell key={name} fill={color} />
            ))}
          </Pie>
          <Tooltip />
        </PieChart>
      </ResponsiveContainer>
      <ul aria-labelledby={id} className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm text-gray-700">
        {data.map(({ name, value, color }) => (
          <li key={name} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
            {name} {Math.round((value / all) * 100) || 0}%
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function Charts({ dailyData, taskStats, sessionStats }: ChartsProps) {
  const t = useT()
  // Prepare data for charts
  // `d.date` is a bare calendar key ("YYYY-MM-DD"), a day of the user's.
  // `new Date("2026-01-02")` parses as UTC midnight, so formatting it with a
  // LOCAL-timezone formatter renders the previous day for any viewer west of UTC —
  // Tuesday's work appeared under Monday on both charts. Format the key as the
  // calendar day it is.
  const formatDayKey = (key: string) => {
    const [y, m, dd] = key.split("-").map(Number)
    if (!y || !m || !dd) return key
    return t.date(key)
  }

  const focusTimeData = dailyData
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
    .map((d) => ({
      ...d,
      date: formatDayKey(d.date)
    }))

  const sessionsPerDayData = focusTimeData.map((d) => ({
    date: d.date,
    sessions: d.sessions
  }))

  const taskStatusData = [
    { name: t("To Do"), value: taskStats.todo, color: TASK_STATUS_COLORS[0] },
    { name: t("In Progress"), value: taskStats.inProgress, color: TASK_STATUS_COLORS[1] },
    { name: t("Completed"), value: taskStats.completed, color: TASK_STATUS_COLORS[2] }
  ]

  const taskPriorityData = [
    { name: t("High"), value: taskStats.highPriority, color: COLORS.danger },
    { name: t("Medium"), value: taskStats.mediumPriority, color: COLORS.warning },
    { name: t("Low"), value: taskStats.lowPriority, color: COLORS.success }
  ]

  return (
    <div className="space-y-6">
      {/* Focus Time Chart */}
      <div className="bg-white rounded-lg shadow-sm p-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-4">{t("Focus Time Over Period")}</h3>
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={focusTimeData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
            <XAxis
              dataKey="date"
              stroke="#666"
              style={{ fontSize: "12px" }}
            />
            <YAxis
              stroke="#666"
              label={{ value: t("Minutes"), angle: -90, position: "insideLeft" }}
              style={{ fontSize: "12px" }}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: "white",
                border: "1px solid #e5e7eb",
                borderRadius: "8px"
              }}
              formatter={(value: number) => [t("{n} min", { n: value }), t("Focus Time")]}
            />
            <Legend />
            <Line
              type="linear"
              dataKey="minutes"
              name={t("minutes|chart")}
              stroke={COLORS.primary}
              strokeWidth={2}
              dot={{ fill: COLORS.primary, r: 4 }}
              activeDot={{ r: 6 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Sessions Per Day Chart */}
      <div className="bg-white rounded-lg shadow-sm p-6">
        <h3 className="text-lg font-semibold text-gray-900 mb-4">{t("Sessions Per Day")}</h3>
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={sessionsPerDayData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
            <XAxis
              dataKey="date"
              stroke="#666"
              style={{ fontSize: "12px" }}
            />
            <YAxis
              stroke="#666"
              label={{ value: t("Sessions"), angle: -90, position: "insideLeft" }}
              style={{ fontSize: "12px" }}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: "white",
                border: "1px solid #e5e7eb",
                borderRadius: "8px"
              }}
              formatter={(value: number) => [value, t("Sessions")]}
            />
            <Legend />
            <Bar dataKey="sessions" name={t("sessions|chart")} fill={COLORS.primary} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Shares title={t("Task Status")} data={taskStatusData} />
        <Shares title={t("Task Priority")} data={taskPriorityData} />
      </div>
    </div>
  )
}
