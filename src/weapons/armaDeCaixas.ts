import * as THREE from 'three';
import type { WeaponDef } from './WeaponDefs';

type Descartavel = THREE.BufferGeometry | THREE.Material;

/**
 * A arma sem arquivo: uma pilha de caixas com a silhueta certa. So' aparece quando o
 * `.glb` daquela arma nao existe, e por isso nao tem mao nem peca que se mexe.
 * Devolve a boca do cano.
 */
export function armaDeCaixas(def: WeaponDef, root: THREE.Group, guarda: <T extends Descartavel>(x: T) => T): THREE.Vector3 {
  const id = def.id;
  const bodyMat = guarda(new THREE.MeshStandardMaterial({
    color: def.bodyColor, roughness: 0.45, metalness: 0.35,
  }));
  const darkMat = guarda(new THREE.MeshStandardMaterial({
    color: 0x1c1f24, roughness: 0.35, metalness: 0.55,
  }));
  const gripMat = guarda(new THREE.MeshStandardMaterial({
    color: 0x1e1a17, roughness: 0.9, metalness: 0.1,
  }));

  const [bw, bh, bd] = def.bodySize;

  // corpo
  const body = new THREE.Mesh(guarda(new THREE.BoxGeometry(bw, bh, bd)), bodyMat);
  body.position.set(0, 0, -bd / 2);
  root.add(body);

  // cano
  const barrel = new THREE.Mesh(
    guarda(new THREE.CylinderGeometry(def.barrelRadius, def.barrelRadius, def.barrelLength, 12)),
    darkMat,
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, bh * 0.12, -bd - def.barrelLength / 2 + 0.02);
  root.add(barrel);

  // punho
  const grip = new THREE.Mesh(guarda(new THREE.BoxGeometry(bw * 0.85, bh * 1.15, bd * 0.28)), gripMat);
  grip.position.set(0, -bh * 0.9, -bd * 0.22);
  grip.rotation.x = -0.28;
  root.add(grip);

  // guarda-mato: um toro cortado le' como "arma" mesmo de relance
  const guard = new THREE.Mesh(
    guarda(new THREE.TorusGeometry(bh * 0.42, 0.008, 6, 12, Math.PI * 1.25)),
    darkMat,
  );
  guard.rotation.set(Math.PI / 2, 0, Math.PI * 0.15);
  guard.position.set(0, -bh * 0.52, -bd * 0.24);
  root.add(guard);

  // gatilho
  const trigger = new THREE.Mesh(
    guarda(new THREE.BoxGeometry(0.012, bh * 0.3, 0.014)), darkMat,
  );
  trigger.position.set(0, -bh * 0.45, -bd * 0.24);
  trigger.rotation.x = 0.25;
  root.add(trigger);

  // mira frontal (aparece bem no ADS)
  const frontSight = new THREE.Mesh(
    guarda(new THREE.BoxGeometry(0.012, bh * 0.3, 0.012)), darkMat,
  );
  frontSight.position.set(0, bh * 0.68, -bd * 0.93);
  root.add(frontSight);

  // carregador / detalhes por arma
  if (id === 'rifle') {
    const mag = new THREE.Mesh(guarda(new THREE.BoxGeometry(bw * 0.7, 0.19, 0.09)), darkMat);
    mag.position.set(0, -bh * 0.95, -bd * 0.55);
    mag.rotation.x = 0.16;
    root.add(mag);

    const stock = new THREE.Mesh(guarda(new THREE.BoxGeometry(bw * 0.8, bh * 0.8, 0.16)), bodyMat);
    stock.position.set(0, -bh * 0.16, 0.07);
    root.add(stock);

    const sight = new THREE.Mesh(guarda(new THREE.BoxGeometry(0.02, 0.05, 0.02)), darkMat);
    sight.position.set(0, bh * 0.62, -bd * 0.85);
    root.add(sight);
  } else if (id === 'shotgun') {
    const tube = new THREE.Mesh(
      guarda(new THREE.CylinderGeometry(0.022, 0.022, def.barrelLength * 0.85, 10)),
      darkMat,
    );
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, -bh * 0.4, -bd - def.barrelLength * 0.42 + 0.02);
    root.add(tube);

    const pump = new THREE.Mesh(guarda(new THREE.BoxGeometry(bw * 1.1, 0.07, 0.14)), gripMat);
    pump.position.set(0, -bh * 0.4, -bd * 0.95);
    root.add(pump);
  } else if (id === 'smg') {
    const mag = new THREE.Mesh(guarda(new THREE.BoxGeometry(bw * 0.7, 0.22, 0.07)), darkMat);
    mag.position.set(0, -bh * 1.05, -bd * 0.42);
    root.add(mag);

    const stock = new THREE.Mesh(guarda(new THREE.BoxGeometry(bw * 0.3, 0.05, 0.14)), darkMat);
    stock.position.set(0, bh * 0.1, 0.08);
    root.add(stock);
  } else if (id === 'sniper') {
    // Luneta: dois aneis e um tubo. E' o que identifica a arma de relance.
    const tube = new THREE.Mesh(
      guarda(new THREE.CylinderGeometry(0.026, 0.026, 0.3, 12)), darkMat,
    );
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, bh * 0.95, -bd * 0.45);
    root.add(tube);

    for (const z of [-0.12, 0.12]) {
      const ring = new THREE.Mesh(
        guarda(new THREE.CylinderGeometry(0.034, 0.034, 0.03, 12)), bodyMat,
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, bh * 0.95, -bd * 0.45 + z);
      root.add(ring);
    }

    const mount = new THREE.Mesh(guarda(new THREE.BoxGeometry(0.02, bh * 0.5, 0.04)), darkMat);
    mount.position.set(0, bh * 0.65, -bd * 0.45);
    root.add(mount);

    const stock = new THREE.Mesh(guarda(new THREE.BoxGeometry(bw * 0.9, bh * 1.1, 0.2)), bodyMat);
    stock.position.set(0, -bh * 0.25, 0.09);
    root.add(stock);

    const bipod = new THREE.Mesh(guarda(new THREE.BoxGeometry(0.012, 0.11, 0.012)), darkMat);
    bipod.position.set(0, -bh * 0.7, -bd - 0.05);
    root.add(bipod);
  } else {
    // pistolas: ferrolho por cima
    const slide = new THREE.Mesh(guarda(new THREE.BoxGeometry(bw * 1.05, 0.045, bd * 0.95)), darkMat);
    slide.position.set(0, bh * 0.5, -bd / 2);
    root.add(slide);
    if (id === 'deagle') {
      const vent = new THREE.Mesh(guarda(new THREE.BoxGeometry(bw * 0.5, 0.02, bd * 0.5)), bodyMat);
      vent.position.set(0, bh * 0.62, -bd * 0.62);
      root.add(vent);
    }
  }

  return new THREE.Vector3(0, bh * 0.12, -bd - def.barrelLength + 0.01);
}
