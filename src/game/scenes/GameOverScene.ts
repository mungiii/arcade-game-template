import Phaser from 'phaser';
import { platform } from '../../platform/sdk';

export class GameOverScene extends Phaser.Scene {
  constructor() {
    super('gameover');
  }

  create(data: { score?: number }): void {
    const { width, height } = this.scale;
    const score = data.score ?? 0;
    this.add
      .text(width / 2, height * 0.38, 'GAME OVER', { fontFamily: 'monospace', fontSize: '72px', color: '#ef476f' })
      .setOrigin(0.5);
    this.add
      .text(width / 2, height * 0.5, `Score ${score}`, { fontFamily: 'monospace', fontSize: '48px', color: '#ffffff' })
      .setOrigin(0.5);
    this.add
      .text(width / 2, height * 0.62, 'Tap or press any key to play again', { fontFamily: 'monospace', fontSize: '26px', color: '#8ecae6' })
      .setOrigin(0.5);

    platform.report({ scene: 'gameover', score, tick: 0, playerX: 0, playerY: 0 });

    // If the player pays to continue, the same run carries on with its score.
    platform.onContinue(() => this.scene.start('play', { continueFrom: score }));

    // Short delay so the key that was held when the run ended does not restart it.
    this.time.delayedCall(400, () => {
      // Pass data explicitly: Phaser reuses the last data when none is given.
      const restart = () => this.scene.start('play', {});
      this.input.keyboard?.once('keydown', restart);
      this.input.once('pointerdown', restart);
    });
  }
}
