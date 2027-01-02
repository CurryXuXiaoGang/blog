'use client'

import Image from 'next/image'
import { useState } from 'react'
import styles from './PostList.module.css'

/** A blank picture written into the address, so that choosing it downloads nothing. */
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

/** The small picture of a listed post, in a box that holds its place whether it loads or not. */
export default function Cover({ src }: { src: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <div className={styles.cover}>
      {!failed && (
        <picture>
          {/* Narrow screens show none (design D15): the thumbnail's address is never chosen. */}
          <source media="(max-width: 639.98px)" srcSet={BLANK} />
          {/* next/image, as it also reports a failure that happened before hydration. */}
          <Image
            src={src}
            alt=""
            width={360}
            height={240}
            loading="lazy"
            unoptimized
            onError={() => setFailed(true)}
          />
        </picture>
      )}
    </div>
  )
}
