import React from "react";
import { Link } from "react-router-dom";
import { Shield } from "lucide-react";

export default function Landing() {
  return (
    <main className="relative min-h-screen overflow-hidden bg-[#080B0F] text-white">
      <div className="absolute inset-x-0 top-0 h-16 border-b border-white/10 bg-[#080B0F]" />
      <div className="relative flex min-h-screen items-center justify-center px-6 py-16 text-center">
        <div className="flex w-full max-w-3xl flex-col items-center">
          <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-lg border border-red-400/60 bg-red-400/10 text-red-200">
            <Shield className="h-9 w-9" aria-hidden="true" />
          </div>

          <h1 className="text-4xl font-semibold tracking-tight text-white sm:text-5xl lg:text-6xl">
            Hybrid Risk Scoring Framework
          </h1>

          <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
            Advanced cybersecurity risk assessment combining technical vulnerability data with contextual and
            business factors for comprehensive threat analysis
          </p>

          <div className="mt-8 flex w-full flex-col items-center gap-4 sm:flex-row sm:justify-center">
            <Link
              to="/login"
              className="w-full rounded-lg bg-red-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-red-950/30 transition hover:bg-red-500 sm:w-auto"
            >
              Login
            </Link>
            <Link
              to="/register"
              className="w-full rounded-lg border border-white/10 bg-white/10 px-6 py-3 text-sm font-semibold text-slate-100 shadow-lg shadow-black/20 transition hover:bg-white/20 sm:w-auto"
            >
              Register
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
