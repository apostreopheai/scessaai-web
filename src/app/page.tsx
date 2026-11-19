import Image from "next/image";

export default function Home() {
  return (
    <main className="min-h-screen bg-white text-black">
      <div className="flex min-h-screen items-center justify-center px-6">
        <div className="flex flex-col items-center text-center">
          <Image
            src="/ScessaAI.svg"
            alt="ScessaAI"
            width={150}
            height={150}
            priority
            className="h-[150px] w-[150px] object-contain"
          />

          <h1 className="mt-6 text-4xl font-semibold tracking-tight">
            ScessaAI
          </h1>

          <p className="mt-3 text-base text-neutral-500">
            Your AI assistant.
          </p>
        </div>
      </div>
    </main>
  );
}