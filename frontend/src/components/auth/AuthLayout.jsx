import React from 'react';
import { TrendingUp, ChevronUp } from 'lucide-react';
import { Card, CardContent } from '../ui/card';
import { Badge } from '../ui/badge';
import { Progress } from '../ui/progress';

const AuthLayout = ({ children }) => {
  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F8F9FA] font-plex">
      {/* Painel Esquerdo Azul-Escuro */}
      <div className="lg:w-1/2 bg-[#0F2670] text-white p-8 lg:p-14 flex flex-col justify-between">
        {/* Logótipo Roadly[cite: 2] */}
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#2563EB] flex items-center justify-center text-white shadow-sm">
            <TrendingUp className="w-5 h-5" />
          </div>
          <span className="text-xl font-bold tracking-tight">Roadly</span>
        </div>

        {/* Texto Principal e Cartões Ilustrativos[cite: 2] */}
        <div className="my-12 max-w-lg">
          <h1 className="text-3xl lg:text-4xl font-bold leading-tight mb-8">
            From feature request to product release, in one place.
          </h1>

          <div className="space-y-4">
            {/* Cartão 1[cite: 2] */}
            <Card className="border-0 shadow-lg bg-white text-slate-900">
              <CardContent className="p-4 flex items-center justify-between">
                <div className="flex items-center gap-3.5">
                  <div className="bg-slate-100 rounded-lg px-2.5 py-1.5 flex flex-col items-center justify-center border border-slate-200">
                    <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
                    <span className="text-xs font-bold text-slate-800 leading-none mt-0.5">
                      42
                    </span>
                  </div>
                  <div>
                    <div className="font-semibold text-sm">Export reports to PDF</div>
                    <div className="text-xs text-slate-500">Reporting • #export</div>
                  </div>
                </div>
                <Badge
                  variant="secondary"
                  className="bg-amber-100 text-amber-800 hover:bg-amber-100 font-medium"
                >
                  Under review
                </Badge>
              </CardContent>
            </Card>

            {/* Cartão 2[cite: 2] */}
            <Card className="border-0 shadow-lg bg-white text-slate-900 ml-4">
              <CardContent className="p-4 flex items-center justify-between">
                <div className="flex items-center gap-3.5">
                  <div className="bg-slate-100 rounded-lg px-2.5 py-1.5 flex flex-col items-center justify-center border border-slate-200">
                    <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
                    <span className="text-xs font-bold text-slate-800 leading-none mt-0.5">
                      27
                    </span>
                  </div>
                  <div>
                    <div className="font-semibold text-sm">Dark mode</div>
                    <div className="text-xs text-slate-500">UI / UX • #theme</div>
                  </div>
                </div>
                <Badge
                  variant="secondary"
                  className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 font-medium"
                >
                  Approved
                </Badge>
              </CardContent>
            </Card>

            {/* Cartão 3[cite: 2] */}
            <Card className="border-0 shadow-lg bg-white text-slate-900 ml-8">
              <CardContent className="p-4">
                <div className="flex justify-between items-center text-xs font-semibold mb-2.5">
                  <span>Release 1.1</span>
                  <span className="text-slate-500 font-normal">Planned</span>
                </div>
                <Progress
                  value={75}
                  className="h-2 bg-slate-200 [&>div]:bg-[#1D4ED8]"
                />
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Rodapé[cite: 2] */}
        <p className="text-sm text-blue-200 max-w-md">
          Customers submit ideas, product owners prioritise, developers deliver.
        </p>
      </div>

      {/* Painel Direito (Formulário) */}
      <div className="lg:w-1/2 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md">{children}</div>
      </div>
    </div>
  );
};

export default AuthLayout;