
export type WriteMessageCallback = (message: string) => void;

export class SfUI {
  public static writeMessageCallback: WriteMessageCallback = () => {};
}
