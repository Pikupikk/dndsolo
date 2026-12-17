declare module "@3d-dice/dice-box" {
  interface DiceBoxConfig {
    container?: string;
    assetPath: string;
    theme?: string;
    themeColor?: string;
    gravity?: number;
    mass?: number;
    friction?: number;
    restitution?: number;
    angularDamping?: number;
    linearDamping?: number;
    spinForce?: number;
    throwForce?: number;
    startingHeight?: number;
    settleTimeout?: number;
    enableShadows?: boolean;
    scale?: number;
  }

  export default class DiceBox {
    constructor(config: DiceBoxConfig);

    init(): Promise<void>;

    roll(notation: string): Promise<unknown>;
  }
}
