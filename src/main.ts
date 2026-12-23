import './style.css';
import { NeonOverdriveGame } from './game';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
new NeonOverdriveGame(canvas);
