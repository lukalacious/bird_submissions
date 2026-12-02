import { redirect } from "next/navigation";
import { Sparkles } from "lucide-react";
import { getYearWrap } from "@/app/actions/wrap-actions";
import { YearWrapView } from "@/components/wrap/year-wrap-view";

export default async function WrapPage() {
  const wrap = await getYearWrap();
  if (!wrap) redirect("/");

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 md:py-8">
      <div className="mb-6 md:mb-8">
        <h1 className="text-2xl md:text-3xl font-bold text-gray-900 mb-1 flex items-center gap-2">
          <Sparkles className="h-7 w-7 text-purple-600" />
          {wrap.year} Year in Birds
        </h1>
        <p className="text-gray-600">
          Who twitched the most each month, and who led the race as the year went on.
        </p>
      </div>
      <YearWrapView wrap={wrap} />
    </div>
  );
}
