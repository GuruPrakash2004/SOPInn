/** The POSInn crest as signage in the 3D scenes (white wordmark: both facades are dark). */
import { useTexture } from '@react-three/drei'
import * as THREE from 'three'

const RATIO = 470 / 541   // height / width of the logo file

export function Sign({ width, position }: { width: number; position: [number, number, number] }) {
  const tex = useTexture('/brand/posinn-dark.png')
  tex.colorSpace = THREE.SRGBColorSpace
  return (
    <mesh position={position}>
      <planeGeometry args={[width, width * RATIO]} />
      <meshBasicMaterial map={tex} transparent toneMapped={false} />
    </mesh>
  )
}
