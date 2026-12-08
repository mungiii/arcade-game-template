import Phaser from 'phaser';
import { platform } from '../../platform/sdk';

export class TitleScene extends Phaser.Scene {
  constructor() {
    super('title');
  }

  create(): void {
    const { width, height } = this.scale;
    this.add
      .text(width / 2, height * 0.35, 'STAR DODGE', { fontFamily: 'monospace', fontSize: '72px', color: '#ffd166' })
      .setOrigin(0.5);
    this.add
      .text(width / 2, height * 0.5, 'Catch stars. Dodge rocks.', { fontFamily: 'monospace', fontSize: '32px', color: '#e6e9f5' })
      .setOrigin(0.5);
    this.add
      .text(width / 2, height * 0.62, 'Tap or press any key', { fontFamily: 'monospace', fontSize: '28px', color: '#8ecae6' })
      .setOrigin(0.5);

    const start = () => this.scene.start('play', {});
    this.input.keyboard?.once('keydown', start);
    this.input.once('pointerdown', start);

    platform.report({ scene: 'title', score: 0, tick: 0, playerX: 0, playerY: 0 });
    platform.ready();
  }
}
