"use client"

import { QRCodeSVG } from "qrcode.react"

import { Card, CardContent } from "@/components/ui/card"

/**
 * The member's ID as a scannable QR.
 *
 * The payload is the same JSON the printed cards carry —
 * {"publicDigitalId":"M21060436E"} — which parseScannedId() in lib/mobile.ts
 * already accepts, so the check-in scanner needs no changes to read a phone
 * screen instead of a card.
 *
 * Settings mirror components/../events/event-qr.tsx: level "H" and a 4-module
 * quiet zone. The reasons differ — that one gets printed and scuffed, this one
 * gets read off a cracked screen at an angle in a hall — but they call for the
 * same tolerance. Fixed white background, never themed: a dark-mode QR with an
 * inverted quiet zone is unreadable to most scanners.
 */

const SIZE = 240
const MARGIN_MODULES = 4

export function MemberIdQr({
  publicDigitalId,
  memberName,
}: {
  publicDigitalId: string
  memberName: string
}) {
  const value = JSON.stringify({ publicDigitalId })

  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-4">
        <div className="rounded-xl border bg-white p-3">
          <QRCodeSVG
            value={value}
            size={SIZE}
            level="H"
            marginSize={MARGIN_MODULES}
            bgColor="#ffffff"
            fgColor="#000000"
            title={`Member ID QR code for ${memberName}`}
          />
        </div>

        <div className="flex flex-col items-center gap-1">
          <p className="font-mono text-sm tracking-wide select-all">
            {publicDigitalId}
          </p>
          <p className="text-xs text-muted-foreground">{memberName}</p>
        </div>

        <p className="max-w-sm text-center text-xs text-pretty text-muted-foreground">
          Turn your screen brightness up if it won&rsquo;t scan. A servant can
          also type the number in by hand.
        </p>
      </CardContent>
    </Card>
  )
}
