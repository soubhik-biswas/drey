import { Logo } from "@/components/ui";

export const metadata = { title: "Smart Organise privacy" };

const POINTS: { title: string; body: string }[] = [
  {
    title: "Your files stay on your computer",
    body: "On a computer folder, Smart Organise runs entirely in your browser. File names, contents, photo details and your rules are read on this device and never sent to Drey or anyone else. There is no upload step.",
  },
  {
    title: "Only what the rules need is read",
    body: "Names, sizes and dates are always read. Photo details (date taken, camera, whether there is a location) are read from the start of each photo. Colours, video lengths and duplicate checks are only worked out when a rule asks for them.",
  },
  {
    title: "Nothing moves until you say so",
    body: "You see where every file will go, and how many, before anything changes. The browser asks you separately for permission to read the folder and to change it.",
  },
  {
    title: "Nothing is deleted or replaced",
    body: "Files are only moved, copied or renamed. If a name is taken, a number is added, like photo (1).jpg. Duplicates are set aside in a folder, never deleted.",
  },
  {
    title: "Undo keeps working",
    body: "Every step is written to a journal in your browser's own storage before it happens, so a run can be finished or put back even after the tab closes. The journal keeps your last five runs, and you can clear it by clearing this site's data.",
  },
  {
    title: "Rules you share carry no files",
    body: "A shared rules link holds only the rules, in the part of the address browsers never send to a server. Opening it changes nothing until you choose a folder and apply.",
  },
  {
    title: "In your Drey storage",
    body: "When you organise a folder in your own Drey storage, the same rules run through Drey's usual moves, copies, renames and tags, with the same access checks and activity history as everything else in Drey. Files are sorted using what Drey already knows about them, so nothing is downloaded to be sorted.",
  },
  {
    title: "No tracking",
    body: "Smart Organise has no analytics and logs no file names or contents.",
  },
];

export default function OrganisePrivacy() {
  return (
    <div className="min-h-dvh bg-paper text-ink">
      <header className="flex h-16 items-center gap-2.5 border-b border-line px-4 md:px-8">
        <a href="/organise" className="flex items-center gap-2.5 text-ink no-underline">
          <Logo size={28} decorative />
          <span className="text-body-lg font-semibold">Smart Organise</span>
        </a>
      </header>
      <main className="mx-auto max-w-[720px] px-4 py-10 md:py-14">
        <h1 className="text-h1">How Smart Organise keeps your files private</h1>
        <p className="mt-3 text-body-lg text-muted">The short version: on your computer, nothing leaves it, nothing is deleted, and everything can be put back.</p>
        <dl className="mt-8 space-y-6">
          {POINTS.map((p) => (
            <div key={p.title}>
              <dt className="text-h3">{p.title}</dt>
              <dd className="mt-1 text-body text-muted">{p.body}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-10">
          <a href="/organise" className="text-link underline-offset-2 hover:underline">
            Back to Smart Organise
          </a>
        </p>
      </main>
    </div>
  );
}
