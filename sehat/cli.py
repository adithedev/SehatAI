from .engine import SehatEngine


def main():
    e = SehatEngine()
    print("SehatAI CLI - type 'exit' to quit")
    while (t := input("You: ").strip().lower()) != "exit":
        r = e.analyze(t)
        print(f"[{r['severity'].upper()}] {r['headline']}  | detected: {', '.join(r['detected']) or '-'}")
        for c in r["conditions"]:
            print(f"  - {c['name']}: {c['probability']:.1%} (because: {', '.join(c['evidence'])})")
        print("  " + "\n  ".join(r["advice"]))


if __name__ == "__main__":
    main()
